import type { OrganizationStatus } from "./organizations.model";

// ==========================================
// WORKSPACE DASHBOARD MODEL
// ==========================================

export interface WorkspaceDashboard {

  organizationId: string;

  organizationName: string;

  workspace: string;

  fullName: string;

  email: string;

  role: string;

  totalUsers: number;

  status: OrganizationStatus;

}