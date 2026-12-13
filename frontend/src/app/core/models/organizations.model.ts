// ==========================================
// ORGANIZATION STATUS
// ==========================================

export type OrganizationStatus =
  'Active' | 'Pending' | 'Suspended';


// ==========================================
// ORGANIZATION MODEL
// ==========================================

export interface Organization {

  id: string;

  name: string;

  workspace: string;

  owner: string;

  email: string;

  users: number;

  registeredDate: string;

  status: OrganizationStatus;

}


// ==========================================
// CREATE ORGANIZATION REQUEST
// ==========================================

export interface OrganizationCreateRequest {

  organizationName: string;

  workspace: string;

  fullName: string;

  email: string;

  password: string;

  confirmPassword: string;

}


// ==========================================
// UPDATE ORGANIZATION REQUEST
// ==========================================

export type OrganizationUpdateRequest = Partial<
  Pick<
    Organization,
    'name' |
    'workspace' |
    'owner' |
    'email' |
    'status'
  >
>;