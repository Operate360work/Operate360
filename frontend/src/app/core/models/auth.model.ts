import type { OrganizationStatus } from "./organizations.model";


// ==========================================
// ADMIN LOGIN REQUEST
// ==========================================

export interface AdminLoginRequest {

  email: string;

  password: string;

  rememberMe: boolean;

}


// ==========================================
// ORGANIZATION LOGIN REQUEST
// ==========================================

export interface OrganizationLoginRequest
  extends AdminLoginRequest {

  workspace: string;

}


// ==========================================
// AUTHENTICATED USER
// ==========================================

export interface AuthUser {

  id: string;

  email: string;

  fullName: string;

  isPlatformAdmin: boolean;

}


// ==========================================
// ORGANIZATION ROLE
// ==========================================

export type OrganizationRole =
  'Owner' |
  'Admin' |
  'Manager' |
  'Employee' |
  'Partner';


// ==========================================
// AUTHENTICATED ORGANIZATION
// ==========================================

export interface AuthOrganization {

  id: string;

  name: string;

  workspace: string;

  role: OrganizationRole;

  status: OrganizationStatus;

}


// ==========================================
// AUTHENTICATION SESSION
// ==========================================

export interface AuthSession {

  authenticated: boolean;

  scope?: 'platform' | 'organization' | 'partner';

  user?: AuthUser;

  organization?: AuthOrganization | null;
  partnerId?: string;
  partnerName?: string;
  partnerRole?: 'partner-admin' | 'partner-user';

}