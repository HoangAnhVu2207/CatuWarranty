export type PmOfflineTab = 'devices' | 'packages' | 'grants';

export type PmOfflineCapabilities = {
  registerDevice?: boolean;
  revokeOwnDevice?: boolean;
  importSignedBundle?: boolean;
  syncOffline?: boolean;
  reconcileOffline?: boolean;
};

export type PmOfflineHostProps = {
  projectId: string;
  queryString: string;
  onQueryChange: (nextQuery: string) => void;
  userId: string;
  capabilities?: PmOfflineCapabilities;
};

export type OfflineListEnvelope<T> = {
  items: T[];
  nextCursor?: string | null;
};

export type OfflineListResult<T> = {
  items: T[];
  isEmpty: boolean;
  pageCount: number;
};

export type OfflineDevice = {
  id: string;
  projectId: string;
  actorId: string;
  deviceId: string;
  revision: number;
  role: string;
  registeredAt: string;
  revokedAt?: string | null;
};

export type OfflinePackage = {
  id: string;
  projectId: string;
  originalActorId: string;
  sourceDeviceRegistrationId: string;
  sourceBatchId: string;
};

export type OfflinePackageItem = {
  originId: string;
  kind: string;
  corePayloadHash: string;
  envelopeHash: string;
  taskId: string;
  assignmentId: string;
  snapshotId: string;
  repairResourceId?: string | null;
};

export type OfflinePackageDetail = {
  id: string;
  packageId?: string;
  projectId?: string;
  version?: string;
  items: OfflinePackageItem[];
};

export type OfflineGrant = {
  id: string;
  projectId: string;
  packageId: string;
  issuedAt: string;
  expiresAt: string;
  revokedAt?: string | null;
};

export type OfflineGrantDetail = OfflineGrant & {
  version?: string;
  recipientDeviceRegistrationId?: string;
  reason?: string;
};

export type PmOfflineContractErrorCode =
  | 'invalid_argument'
  | 'malformed_envelope'
  | 'malformed_item'
  | 'identity_mismatch'
  | 'cursor_cycle';

export class PmOfflineContractError extends Error {
  constructor(
    readonly code: PmOfflineContractErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PmOfflineContractError';
  }
}
