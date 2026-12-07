import {
  Component,
  inject,
  signal
} from '@angular/core';

import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators
} from '@angular/forms';

import { Router } from '@angular/router';

import {
  AuthService
} from '../../../core/services/auth.service';


// ==========================================
// CUSTOM VALIDATORS
// ==========================================

function passwordMatchValidator(

  control: AbstractControl

): ValidationErrors | null {

  const password = control.get('password')?.value;

  const confirmPassword =
    control.get('confirmPassword')?.value;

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


// ==========================================
// COMPONENT
// ==========================================

@Component({

  selector: 'app-multi-tenant-login',

  imports: [ReactiveFormsModule],

  templateUrl: './multi-tenant-login.html',

  styleUrl: './multi-tenant-login.css'

})
export class MultiTenantLogin {

  private readonly fb = inject(FormBuilder);

  private readonly router = inject(Router);

  private readonly auth = inject(AuthService);


  // UI state

  readonly showRegistration = signal(false);

  readonly showLoginPassword = signal(false);

  readonly showRegistrationPassword = signal(false);

  readonly showConfirmPassword = signal(false);

  readonly isLoggingIn = signal(false);

  readonly isRegistering = signal(false);


  // Messages

  readonly loginError = signal('');

  readonly loginSuccess = signal('');

  readonly registrationError = signal('');


  // ==========================================
  // LOGIN FORM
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

      [Validators.required]

    ],

    rememberMe: [false]

  });


  // ==========================================
  // REGISTRATION FORM
  // ==========================================

  readonly registrationForm =
    this.fb.nonNullable.group({

      organizationName: [

        '',

        [

          Validators.required,

          Validators.maxLength(255),

          whitespaceValidator

        ]

      ],

      workspace: [

        '',

        [

          Validators.required,

          Validators.minLength(3),

          Validators.maxLength(63),

          Validators.pattern(
            /^[a-z0-9]+(?:-[a-z0-9]+)*$/
          )

        ]

      ],

      fullName: [

        '',

        [

          Validators.required,

          Validators.maxLength(150),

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

          Validators.minLength(8),

          Validators.maxLength(128)

        ]

      ],

      confirmPassword: [

        '',

        [Validators.required]

      ]

    }, {

      validators: passwordMatchValidator

    });


  // ==========================================
  // SWITCH BETWEEN FORMS
  // ==========================================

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


  // ==========================================
  // PASSWORD VISIBILITY
  // ==========================================

  toggleLoginPassword(): void {

    this.showLoginPassword.update(value => !value);

  }


  toggleRegistrationPassword(): void {

    this.showRegistrationPassword.update(

      value => !value

    );

  }


  toggleConfirmPassword(): void {

    this.showConfirmPassword.update(value => !value);

  }


  // ==========================================
  // VALIDATION HELPERS
  // ==========================================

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

    const control =
      this.registrationForm.controls[field];

    return control.invalid &&

      (control.touched || control.dirty);

  }


  hasPasswordMismatch(): boolean {

    const confirmPassword =

      this.registrationForm.controls.confirmPassword;

    return (

      this.registrationForm.hasError('passwordMismatch')

      &&

      (confirmPassword.touched || confirmPassword.dirty)

    );

  }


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

    const control =
      this.registrationForm.controls[field];

    if (

      control.hasError('required')

      ||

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

      const length = control.getError(
        'minlength'
      ).requiredLength;

      return `Minimum ${length} characters required.`;

    }

    if (control.hasError('maxlength')) {

      const length = control.getError(
        'maxlength'
      ).requiredLength;

      return `Maximum ${length} characters allowed.`;

    }

    return '';

  }


  // ==========================================
  // ORGANIZATION LOGIN
  // ==========================================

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

    const data = this.loginForm.getRawValue();

    try {

      await this.auth.organizationLogin({

        workspace: data.workspace.trim(),

        email: data.email.trim().toLowerCase(),

        password: data.password,

        rememberMe: data.rememberMe

      });

      this.loginSuccess.set('Login successful.');

      const navigated = await this.router.navigate([

        '/workspace/dashboard'

      ]);

      if (!navigated) {

        this.loginSuccess.set('');

        this.loginError.set(

          'Unable to open organization dashboard.'

        );

        return;

      }

      this.loginForm.reset();

      this.showLoginPassword.set(false);

    } catch (error) {

      this.loginSuccess.set('');

      this.loginError.set(

        this.auth.getErrorMessage(

          error,

          'Unable to complete organization login.'

        )

      );

    } finally {

      this.isLoggingIn.set(false);

    }

  }


  // ==========================================
  // ORGANIZATION REGISTRATION
  // ==========================================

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

    const data = this.registrationForm.getRawValue();

    try {

      await this.auth.registerOrganization({

        organizationName: data.organizationName.trim(),

        workspace: data.workspace.trim(),

        fullName: data.fullName.trim(),

        email: data.email.trim().toLowerCase(),

        password: data.password,

        confirmPassword: data.confirmPassword

      });

      this.registrationForm.reset();

      this.showRegistrationPassword.set(false);

      this.showConfirmPassword.set(false);

      this.loginForm.reset({

        workspace: data.workspace.trim(),

        email: data.email.trim().toLowerCase(),

        password: '',

        rememberMe: false

      });

      this.showRegistration.set(false);

      this.loginSuccess.set(

        'Organization created successfully. Please sign in.'

      );

    } catch (error) {

      this.registrationError.set(

        this.auth.getErrorMessage(

          error,

          'Unable to create organization.'

        )

      );

    } finally {

      this.isRegistering.set(false);

    }

  }


  // ==========================================
  // ADMINISTRATOR LOGIN NAVIGATION
  // ==========================================

  async openAdminLogin(): Promise<void> {

    if (this.isLoggingIn()) {

      return;

    }

    await this.router.navigate(['/admin/login']);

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
  // COMMON HELPERS
  // ==========================================

  private clearMessages(): void {

    this.loginError.set('');

    this.loginSuccess.set('');

    this.registrationError.set('');

  }

}