export type PmProjectSummary = {
  projectId: string;
  name: string;
  projectCode?: string | null;
  status?: string | null;
  primaryProjectManagerName?: string | null;
};

export type PmWarrantyOverview = {
  startDate?: string | null;
  endDate?: string | null;
  status?: string | null;
};

export type PmProjectOverview = {
  projectId: string;
  status?: string | null;
  lifecycleState?: string | null;
  locality?: string | null;
  localityName?: string | null;
  routeLengthMeters?: number | null;
  totalLengthMeters?: number | null;
  lengthAvailability?: string | null;
  warranties?: PmWarrantyOverview[] | null;
  warrantyStatus?: string | null;
  activeWarrantyCount?: number | null;
  openDefects?: {value?: number | null; availability?: string | null} | null;
  openDefectCount?: number | null;
  primaryProjectManagerName?: string | null;
};

export type PmWarrantySummary = {
  active: boolean;
  expiring: boolean;
  label: string;
};

export type PmDashboardFilter = 'all' | 'defects' | 'warranty';
export type PmDashboardView = 'list' | 'cards';

export type PmEnrichedProject = {
  project: PmProjectSummary;
  code: string;
  locality: string;
  pmName: string;
  lengthMeters: number | null;
  openDefects: number | null;
  warranty: PmWarrantySummary | null;
};

export type PmWorkPackageRoadSection = {
  roadSectionId: string;
  code?: string | null;
  name?: string | null;
  currentVersionId?: string | null;
  versionNo?: number | null;
};

export type PmWorkPackageWarranty = {
  id?: string;
  warrantyId?: string;
  roadSectionId?: string | null;
  handoverDocumentId?: string | null;
  sourceDocumentId?: string | null;
  handoverDate?: string | null;
  warrantyStartDate?: string | null;
  warrantyEndDate?: string | null;
  status?: string | null;
};

export type PmWorkPackage = {
  projectId: string;
  name: string;
  code?: string | null;
  projectCode?: string | null;
  description?: string | null;
  status: string;
  engineeringUtmSrid?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  rowVersion?: string;
  roadSections?: PmWorkPackageRoadSection[] | null;
  warranties?: PmWorkPackageWarranty[] | null;
};

export type PmPrimaryManager = {
  membershipId?: string;
  userId?: string;
  displayName: string;
  validFrom?: string;
  validTo?: string | null;
};
