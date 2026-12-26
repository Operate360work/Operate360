export type PartnerStatus =
  | 'Active'
  | 'Pending'
  | 'Suspended'
  | 'Archived';

export type PartnerType =
  | 'Internal'
  | 'External';

export interface Partner {
  id: string;
  name: string;
  code: string;
  type: PartnerType;
  contactPerson: string;
  email: string;
  phone: string;
  status: PartnerStatus;
  registeredDate: string;
  accountCreated: boolean;
  accountActive: boolean;
  engineAccess: PartnerEngineAccess;
}

export interface PartnerCreateRequest {
  name: string;
  code: string;
  type: PartnerType;
  contactPerson: string;
  email: string;
  phone: string;
}

export interface PartnerUpdateRequest
  extends PartnerCreateRequest {
  status: PartnerStatus;
}
export type PartnerEngineAccess = Record<string, string[]>;
