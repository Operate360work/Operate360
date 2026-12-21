export type UserRole = 'Manager' | 'Employee';
export interface ManagedUser {
  id: string;
  full_name: string;
  email: string;
  is_active: boolean;
  created_at: string;
  memberships: { organization_id: string; organization: string; role: UserRole }[];
}
export interface UserInput {
  full_name: string;
  email: string;
  password?: string;
  organization_id?: string;
  role?: UserRole;
  is_active: boolean;
}
