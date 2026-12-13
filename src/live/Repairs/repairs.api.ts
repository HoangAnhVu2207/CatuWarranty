import {ApiError, pages, request, writeJson} from '../core/http';
import {defectName} from '../core/labels';

export type RepairItem = {
  id: string;
  obligationId?: string;
  mode: string;
  state: string;
  version: string;
  projectId: string;
  defectId: string;
  repairPlan?: string;
  checklistVersion?: string;
  defectTypeCode?: string;
  defectType?: string;
  locationLabel?: string;
  locationSummary?: string;
  stationLabel?: string;
  roadName?: string;
  assigneeDisplayName?: string;
  effectiveDecisionId?: string | null;
  currentBinding?: {id: string; taskId?: string; assignmentId?: string; checklistVersion?: string} | null;
  sourceContext?: {
    originProjectId?: string;
    responsibilityProjectId?: string;
    defectId?: string;
    defectTypeCode?: string;
    defectStatus?: string;
    defectVersion?: string;
    routeVersionId?: string | null;
    scope?: {
      physicalRoadId?: string;
      routeVersionId?: string;
      segmentSetId?: string | null;
      layoutRevisionId?: string | null;
      slabId?: string | null;
      fromMeters?: number;
      toMeters?: number;
      offsetFromMeters?: number;
      offsetToMeters?: number;
    } | null;
    task?: {
      taskId?: string;
      assignmentId?: string;
      routeVersionId?: string;
      segmentSetId?: string | null;
      layoutRevisionId?: string | null;
      slabId?: string | null;
    } | null;
  } | null;
};

export type RepairSourceDefect = {
  defectId?: string;
  defectTypeCode?: string;
  typeCode?: string;
  severity?: string;
  roadName?: string;
  stationLabel?: string;
  locationLabel?: string;
  segmentSequence?: number | null;
  startStationMeters?: number | null;
  endStationMeters?: number | null;
};

export type RepairGroup = 'waiting-assign' | 'needs-check' | 'completed' | 'cancelled';

export function repairGroup(item: RepairItem): RepairGroup {
  if (item.state === 'AwaitingApproval' || item.state === 'ReadyToAssign') return 'waiting-assign';
  if (item.state === 'Confirmed') return 'completed';
  if (item.state === 'Cancelled') return 'cancelled';
  return 'needs-check';
}

export function repairNextStep(item: RepairItem): string {
  const fast = isFastTrack(item);
  switch (item.state) {
    case 'AwaitingApproval':
      return 'Giám sát viên duyệt phương án sửa chữa';
    case 'ReadyToAssign':
      return 'Quản lý dự án phân công đội sửa chữa';
    case 'Assigned':
      return 'Đội sửa chữa triển khai thi công hiện trường';
    case 'InProgress':
      return 'Đội sửa chữa hoàn thiện và nộp ảnh Trước/Sau';
    case 'Submitted':
      return 'Quản lý dự án rà soát báo cáo sửa chữa';
    case 'Reviewed':
      return fast ? 'Quản lý dự án xác nhận hoàn tất Fast Track' : 'Giám sát viên nghiệm thu xác nhận hoàn tất';
    case 'CorrectionRequired':
      return 'Đội sửa chữa và PM bổ sung hồ sơ theo yêu cầu đính chính';
    case 'Confirmed':
      return 'Đã hoàn tất nghiệm thu (có thể đính chính nếu phát sinh)';
    case 'Cancelled':
      return 'Hạng mục đã hủy — không tính là hoàn tất';
    default:
      return 'Kiểm tra chi tiết hồ sơ sửa chữa';
  }
}

function formatKm(meters: number | null | undefined): string {
  if (meters == null || !Number.isFinite(meters)) return '';
  const rounded = Math.round(Math.abs(meters));
  return 'Km ' + (meters < 0 ? '−' : '') + Math.floor(rounded / 1000) + '+' + String(rounded % 1000).padStart(3, '0');
}

export function repairDisplayName(item: RepairItem, source?: RepairSourceDefect | null): string {
  const typeCode = source?.defectTypeCode || source?.typeCode || item.defectTypeCode || item.defectType;
  const typeLabel = typeCode ? defectName(typeCode) : '';
  const station =
    source?.stationLabel ||
    item.stationLabel ||
    (source?.startStationMeters != null ? formatKm(source.startStationMeters) : '') ||
    (source?.segmentSequence != null ? `Đoạn ${source.segmentSequence}` : '');
  const location = source?.locationLabel || item.locationLabel || item.locationSummary || source?.roadName || item.roadName || '';
  const place = [station, location].filter(Boolean).join(' · ');
  if (typeLabel && place) return `${typeLabel} — ${place}`;
  if (typeLabel) return item.repairPlan ? `${typeLabel} · ${item.repairPlan}` : typeLabel;
  if (place && item.repairPlan) return `${item.repairPlan} (${place})`;
  return item.repairPlan || 'Hạng mục sửa chữa';
}

export async function readSourceDefect(path: string, signal: AbortSignal): Promise<RepairSourceDefect | null> {
  try {
    return await request<RepairSourceDefect>(path + '/source-defect', {signal});
  } catch {
    return null;
  }
}

export type RepairEligibility = {
  itemId: string;
  bindingId: string;
  eligible: boolean;
  sourceMapping: string;
  policyState: string;
  originalVerifiedStart?: string | null;
  executionExpiresAt?: string | null;
  missingReasons: string[];
};

export type RepairPackagePlanning = {
  packageId?: string;
  id?: string;
  name?: string;
  title?: string;
  status?: string;
  plannedStartAt?: string | null;
  plannedEndAt?: string | null;
  itemCount?: number;
  totalItems?: number;
  notes?: string;
};

export type TaskAssignee = {
  taskId: string;
  userId?: string;
  assigneeId?: string;
  displayName?: string;
  fullName?: string;
  email?: string;
  role?: string;
};

export const correctionResults = {
  UNREPAIRED: 'Chưa sửa chữa',
  REPORTED_AWAITING_REVIEW: 'Đã báo cáo, chờ xét lại',
  CONFIRMED: 'Xác nhận hoàn tất',
};

export type CorrectionInput = {
  supersedesDecisionId: string;
  result: keyof typeof correctionResults;
  reason: string;
  basis: {text: string; evidenceReferenceIds: string[]};
};

export function isNormalRepair(item: RepairItem) {
  return item.mode.toUpperCase() === 'NORMAL';
}

export function isFastTrack(item: RepairItem) {
  return item.mode.toUpperCase() === 'FASTTRACK';
}

export const repairStatus: Record<string, string> = {
  AwaitingApproval: 'Chờ duyệt phương án',
  ReadyToAssign: 'Đã duyệt · chờ phân công đội sửa chữa',
  Assigned: 'Đã giao đội sửa chữa',
  InProgress: 'Đang sửa chữa',
  Submitted: 'Chờ quản lý dự án xem báo cáo',
  Reviewed: 'Chờ xác nhận hoàn tất',
  Confirmed: 'Đã xác nhận hoàn tất',
  Cancelled: 'Đã hủy',
  CorrectionRequired: 'Cần chỉnh hồ sơ',
};

export function repairStatusLabel(item: RepairItem) {
  if (isFastTrack(item) && item.state === 'ReadyToAssign') return 'Chờ phân công đội sửa chữa';
  if (isFastTrack(item) && item.state === 'Reviewed') return 'Chờ quản lý dự án xác nhận hoàn tất';
  return repairStatus[item.state] || 'Chưa xác định trạng thái';
}

export function supervisorDecision(state: string) {
  if (state === 'AwaitingApproval') return 'approve';
  if (state === 'Reviewed') return 'final-confirmation';
  return null;
}

export const repairRoot = (project: string) => '/projects/' + project + '/repair-packages';

export type RepairActualScopeInput = {
  physicalRoadId: string;
  routeVersionId: string;
  segmentSetId: string | null;
  layoutRevisionId: string | null;
  slabId: string | null;
  fromMeters: number;
  toMeters: number;
  offsetFromMeters: number;
  offsetToMeters: number;
};

export type RepairObligationInput = {
  kind: 'FORMAL_REPAIR' | 'TEMPORARY_SAFETY';
  mandatory: boolean;
  scope: RepairActualScopeInput;
  reason: string;
};

export type RepairPackageCreateInput = {
  defectId: string;
  defectVersion: string;
  obligations: RepairObligationInput[];
  reason: string;
};

export type RepairItemProposeInput = {
  obligationId: string;
  mode: 'NORMAL' | 'FAST_TRACK';
  repairPlan: string;
  checklistVersion: string;
  reason: string;
};

export type RepairItemAssignInput = {
  task: {
    defectId: string;
    defectVersion: string;
    surveyId: string | null;
    sourceKind: string;
    routeVersionId: string;
    segmentSetId: string | null;
    layoutRevisionId: string | null;
    slabId: string | null;
    purpose: 'POST_REPAIR';
    requiredMeasurementType: number;
    measurementScope: string;
    instructions: string | null;
    assignedToUserId: string;
    dueAt: string;
  };
  policyRevisionId: string | null;
  reason: string;
};

export type RepairTaskBindingView = {
  itemId: string;
  obligationId: string;
  taskId: string;
  assignmentId: string;
  mode: string;
  routeVersionId: string;
  segmentSetId?: string | null;
};

export type RepairAttemptReviewInput = {
  fieldSubmissionId: string;
  decision: 'ACCEPT' | 'SUPPLEMENT';
  reason: string;
};

export type RepairAttemptReviewView = {
  reviewId: string;
  itemId: string;
  submissionId: string;
  decision: string;
  receiptActivation?: string;
};

export type RepairEvidenceHistoryView = {
  fileId: string;
  fileVersion?: string | null;
  sha256?: string | null;
  purpose: string;
  verified?: boolean;
  sourceKind?: string;
  sourceId?: string;
  capturedAt?: string | null;
};

export type RepairHistoryView = {
  item?: RepairItem;
  decisions: Array<{
    id: string;
    mode?: string;
    actorId?: string;
    role: string;
    reason: string;
    at: string;
    result: string;
    supersedesDecisionId?: string | null;
    basis?: {text: string; evidence?: RepairEvidenceHistoryView[]} | null;
  }>;
  attempts: Array<{
    id: string;
    taskId: string;
    crewId?: string;
    performed?: boolean;
    unperformedReason?: string | null;
    startedAt?: string | null;
    finishedAt?: string | null;
    serverReceivedAt: string;
    timeProvenance?: string;
    evidence: RepairEvidenceHistoryView[];
  }>;
  reviewRequests?: Array<{
    id: string;
    role: string;
    reason: string;
    at: string;
  }>;
  intakeSubmissions?: Array<{
    id: string;
    attemptId: string;
    submissionId: string;
    taskId: string;
    effective: boolean;
  }>;
  attemptReviews?: Array<{
    id: string;
    attemptId: string;
    submissionId: string;
    role: string;
    decision: string;
    reason: string;
    at: string;
    current: boolean;
  }>;
};

export const REPAIR_MEASUREMENT_TYPES = [
  {code: 1, label: 'Độ sâu lún'},
  {code: 2, label: 'Chênh cao tấm bê tông'},
  {code: 3, label: 'Xói lở lề đường'},
  {code: 4, label: 'Diện tích hư hỏng'},
  {code: 5, label: 'Chiều dài lún'},
  {code: 6, label: 'Chiều rộng lún'},
] as const;

export function repairOwnerHandoff(item: RepairItem): {owner: string; tone: 'ok' | 'wait' | 'issue' | 'neutral'; summary: string} {
  const fast = isFastTrack(item);
  switch (item.state) {
    case 'AwaitingApproval':
      return {owner: 'Giám sát viên', tone: 'wait', summary: 'Chờ Giám sát viên duyệt phương án sửa chữa'};
    case 'ReadyToAssign':
      return {owner: 'Quản lý dự án', tone: 'wait', summary: 'PM phân công Đội sửa chữa thực hiện'};
    case 'Assigned':
      return {owner: 'Đội sửa chữa', tone: 'neutral', summary: 'Đội sửa chữa tiếp nhận và triển khai hiện trường'};
    case 'InProgress':
      return {owner: 'Đội sửa chữa', tone: 'neutral', summary: 'Đội sửa chữa đang thi công và hoàn thiện ảnh Trước/Sau'};
    case 'Submitted':
      return {owner: 'Quản lý dự án', tone: 'wait', summary: 'PM xem xét kết quả và quyết định chấp nhận hoặc yêu cầu bổ sung'};
    case 'Reviewed':
      return fast
        ? {owner: 'Quản lý dự án', tone: 'wait', summary: 'Chờ PM xác nhận hoàn tất Fast Track'}
        : {owner: 'Giám sát viên', tone: 'wait', summary: 'Đã chuyển Giám sát viên nghiệm thu xác nhận hoàn tất'};
    case 'CorrectionRequired':
      return {owner: 'Đội sửa chữa & PM', tone: 'issue', summary: 'Cần bổ sung hồ sơ theo yêu cầu đính chính'};
    case 'Confirmed':
      return {owner: 'Hoàn tất', tone: 'ok', summary: 'Hạng mục đã được nghiệm thu xác nhận hoàn tất'};
    case 'Cancelled':
      return {owner: 'Đã hủy', tone: 'neutral', summary: 'Hạng mục đã hủy'};
    default:
      return {owner: 'Đang theo dõi', tone: 'neutral', summary: repairNextStep(item)};
  }
}

export async function readRepairHistory(project: string, pack: string, item: string, signal: AbortSignal): Promise<RepairHistoryView> {
  return request<RepairHistoryView>(`${repairPackagePath(project, pack)}/items/${encodeURIComponent(item)}/history`, {signal});
}

export type RepairPackageView = {
  id: string;
  projectId: string;
  defectId: string;
  allMandatoryResolved: boolean;
  unresolvedMandatoryObligationIds: string[];
  items: RepairItem[];
  version: string;
};

type RepairPackageSummary = Omit<RepairPackageView, 'unresolvedMandatoryObligationIds' | 'items'>;

export function repairPackagePath(project: string, packageId: string) {
  return `${repairRoot(encodeURIComponent(project))}/${encodeURIComponent(packageId)}`;
}

/**
 * The collections supply the package version and the obligation linked to each item.
 */
export async function readRepairPackage(project: string, packageId: string, signal: AbortSignal) {
  const summaries = await pages<RepairPackageSummary>(repairRoot(project), signal);
  const summary = summaries.find(value => value.id === packageId && value.projectId === project);
  if (!summary) return null;
  const items = await pages<RepairItem>(`${repairPackagePath(project, packageId)}/items`, signal);
  return {...summary, items};
}

export function repairItemHref(project: string, pack: string, item: string) {
  return '#/' + project + '/repairs/' + pack + '/' + item;
}

export async function repairItems(project: string, signal: AbortSignal) {
  const root = repairRoot(project);
  const packs = await pages<{id: string}>(root, signal);
  const rows: {item: RepairItem; pack: string}[] = [];
  for (let i = 0; i < packs.length; i += 5) {
    const group = await Promise.all(packs.slice(i, i + 5).map(async pack => {
      const items = await pages<RepairItem>(root + '/' + pack.id + '/items', signal);
      return items.map(item => ({pack: pack.id, item}));
    }));
    rows.push(...group.flat());
  }
  const needsDecision = (item: RepairItem) => Number(isNormalRepair(item) && !!supervisorDecision(item.state));
  return rows.sort((a, b) => needsDecision(b.item) - needsDecision(a.item));
}

export async function normalRepairs(project: string, signal: AbortSignal) {
  return (await repairItems(project, signal)).filter(({item}) => isNormalRepair(item));
}

export async function readRepairEligibility(path: string, item: RepairItem, signal: AbortSignal) {
  const awaitingAssignment = item.state === 'ReadyToAssign' || item.state === 'AwaitingApproval';
  if (item.currentBinding === null || (!item.currentBinding && awaitingAssignment)) return null;
  try {
    const data = await request<RepairEligibility>(path + '/eligibility', {signal});
    if (data.itemId !== item.id || (item.currentBinding && data.bindingId !== item.currentBinding.id)) {
      throw Error('Phân công đã thay đổi. Vui lòng tải lại hạng mục.');
    }
    return data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 409 && error.code === 'repair_binding_not_current') return null;
    throw error;
  }
}

export async function readPackagePlanning(project: string, packId: string, signal: AbortSignal): Promise<RepairPackagePlanning | null> {
  try {
    return await request<RepairPackagePlanning>(`${repairRoot(project)}/${encodeURIComponent(packId)}/planning`, {signal});
  } catch {
    return null;
  }
}

export async function readTaskAssignees(project: string, taskIds: string[], signal: AbortSignal): Promise<TaskAssignee[]> {
  const unique = [...new Set(taskIds.filter(Boolean))];
  if (!unique.length) return [];
  try {
    const query = new URLSearchParams({taskIds: unique.join(',')});
    const raw = await request<unknown>(`/projects/${encodeURIComponent(project)}/task-assignees?${query}`, {signal});
    if (Array.isArray(raw)) return raw as TaskAssignee[];
    if (raw && typeof raw === 'object') {
      const items = (raw as {items?: unknown; assignees?: unknown}).items ?? (raw as {assignees?: unknown}).assignees;
      if (Array.isArray(items)) return items as TaskAssignee[];
    }
    return [];
  } catch {
    return [];
  }
}

export function correctRepair(path: string, input: CorrectionInput, key: string, version: string) {
  return writeJson<{id: string; itemId: string; supersedesDecisionId: string; itemState: string}>(
    path + '/corrections', 'POST', JSON.stringify(input), key, version,
  );
}

// ---------------------------------------------------------------------------
// PM Advanced Repair Operations (Policies, Planning, Lifecycle, Safety, Notification Supervisor)
// ---------------------------------------------------------------------------

export type RepairMeasurementRule = {
  code: string;
  unit: string;
  minimum: number;
  maximum: number;
};

export type PolicyDiscoveryItem = {
  id: string;
  kind: 'DRAFT' | 'REVISION' | string;
  state: string;
  defectTypeCode: string;
  checklistVersion: string;
  revision?: number | null;
  at: string;
  applicable: boolean;
  version: string;
};

export type RepairPolicyView = {
  id: string;
  projectId: string;
  currentChangeId?: string | null;
  publishedRevisionId?: string | null;
  revision?: number | null;
  defectTypeCode: string;
  checklistVersion: string;
  measurements: RepairMeasurementRule[];
  stopConditions: string[];
  state: string;
  actorId: string;
  at: string;
  reason: string;
  version: string;
  draftChangeReason?: string | null;
  publishReason?: string | null;
  revokeReason?: string | null;
};

export type RepairPolicyDefinitionInput = {
  defectTypeCode: string;
  checklistVersion: string;
  measurements: RepairMeasurementRule[];
  stopConditions: string[];
  reason: string;
};

export type RepairPolicyReasonInput = {
  reason: string;
};

export type PackagePlanningDetail = {
  id: string;
  name?: string | null;
  description?: string | null;
  plannedDueAt?: string | null;
  createdBy?: string | null;
  createdAt?: string | null;
  version: string;
};

export type PackagePlanningInput = {
  name: string | null;
  description: string | null;
  plannedDueAt: string | null;
  reason: string;
};

export type ItemPlanningDetail = {
  id: string;
  plannedQuantity?: number | null;
  plannedUnit?: string | null;
  plannedMaterials?: string | null;
  version: string;
};

export type ItemPlanningInput = {
  plannedQuantity: number | null;
  plannedUnit: string | null;
  plannedMaterials: string | null;
  reason: string;
};

export type WebMetadataVersion = {
  version: string;
};

export type RepairLifecycleHandoverInput = {
  firstStartId: string;
  recipientUserId: string;
  performedPortion: string;
  safetyState: string;
};

export type RepairCancellationInput = {
  reason: string;
  handover: RepairLifecycleHandoverInput | null;
};

export type RepairNormalContinuationInput = {
  repairPlan: string;
  checklistVersion: string;
  reason: string;
  handover: RepairLifecycleHandoverInput | null;
};

export type RepairLifecycleView = {
  sourceItemId: string;
  successorItemId?: string | null;
  obligationId: string;
  cancellationEventId?: string | null;
  handoverEventId?: string | null;
  continuationId?: string | null;
  sourceState: string;
  successorState?: string | null;
  sourceVersion: string;
  successorVersion?: string | null;
};

export type RepairReviewRequestInput = {
  reason: string;
};

export type RepairReviewRequestView = {
  id: string;
  itemId: string;
  decisionId: string;
  actorId: string;
  role: string;
  reason: string;
  at: string;
  version: string;
};

export type NotificationSupervisorView = {
  assignmentId: string;
  supervisorId: string;
  status: string;
  assignedAt: string;
  revokedAt?: string | null;
  version: string;
};

export type SafetyObligationScopeView = {
  physicalRoadId: string;
  locationVersion: string;
  routeLabel: string;
  fromMeters: number;
  toMeters: number;
  offsetFromMeters: number;
  offsetToMeters: number;
};

export type TemporarySafetyObligationView = {
  safetyObligationId: string;
  formalObligationId: string;
  packageId: string;
  itemId: string;
  defectId: string;
  kind: string;
  mandatory: boolean;
  scope: SafetyObligationScopeView;
  resolved: boolean;
  originProjectId: string;
  responsibilityProjectId: string;
  version: string;
};

export type TemporarySafetyObligationSourcesView = {
  packageId: string;
  itemId: string;
  defectId: string;
  formalObligationId: string;
  responsibilityProjectId: string;
  packageVersion: string;
  itemVersion: string;
  formalScope: SafetyObligationScopeView;
  binding?: {
    taskId?: string;
    assignmentId?: string;
    crewId?: string;
    routeVersionId?: string;
    segmentSetId?: string | null;
    layoutRevisionId?: string | null;
    slabId?: string | null;
  } | null;
  items: TemporarySafetyObligationView[];
};

export type TemporarySafetyObligationInput = {
  scope: RepairActualScopeInput;
  mandatory: boolean;
  reason: string;
};

export type CrewSafetyMeasureList = {
  measureIds: string[];
};

export type RepairSafetyCheckView = {
  id: string;
  actorId: string;
  at: string;
  result: string;
  findings: string;
  evidenceLinkIds: string[];
};

export type RepairSafetyWarningView = {
  id: string;
  sourceCheckId: string;
  intendedActorId: string;
  serverReceivedAt: string;
  originalDueAt: string;
  reason: string;
};

export type RepairSafetyAcknowledgementView = {
  id: string;
  warningId: string;
  actorId: string;
  at: string;
  afterOriginalDue: boolean;
};

export type RepairSafetyEvidenceLink = {
  evidenceLinkId: string;
  fileId: string;
};

export type SafetyObligationReadView = {
  resolved: boolean;
  originProjectId: string;
  responsibilityProjectId: string;
  version: string;
  scope: SafetyObligationScopeView;
};

export type SafetyResolutionView = {
  id: string;
  actorId: string;
  at: string;
  outcome: string;
  checkId: string;
  reason: string;
  condition: string;
  checklistConfirmation: string;
  measureVersion: string;
  obligationVersion: string;
};

export type RepairSafetyView = {
  id: string;
  projectId: string;
  defectId: string;
  formalObligationId: string;
  safetyObligationId: string;
  responsibleActorId: string;
  installedAt?: string | null;
  firstCheckDueAt?: string | null;
  currentCheckId?: string | null;
  checks: RepairSafetyCheckView[];
  warnings: RepairSafetyWarningView[];
  acknowledgements: RepairSafetyAcknowledgementView[];
  version: string;
  eligibleEvidenceLinks?: RepairSafetyEvidenceLink[] | null;
  obligation?: SafetyObligationReadView | null;
  resolution?: SafetyResolutionView | null;
};

export type RepairSafetyCreateInput = {
  formalRepairObligationId: string;
  safetyObligationId: string;
  responsibleActorId: string;
  checkSchedule: string;
  replacementCondition: string;
  removalCondition: string;
  reason: string;
};

export type RepairSafetyResolveInput = {
  checkId: string;
  outcome: 'REMOVED' | 'REPLACED';
  conditionSatisfied: boolean;
  checklistConfirmation: string;
  reason: string;
  evidenceIds: string[];
  obligationVersion: string;
};

export type RepairPackageRef = {
  id: string;
  projectId: string;
  defectId?: string;
  allMandatoryResolved?: boolean;
  version?: string;
};

export async function readRepairPackages(project: string, signal: AbortSignal): Promise<RepairPackageRef[]> {
  return pages<RepairPackageRef>(repairRoot(encodeURIComponent(project)), signal);
}

export async function readRepairPolicies(
  project: string,
  kind: 'REVISION' | 'DRAFT',
  signal: AbortSignal,
  opts?: {defectTypeCode?: string; applicableOnly?: boolean},
): Promise<PolicyDiscoveryItem[]> {
  const params = new URLSearchParams({kind});
  if (opts?.defectTypeCode) params.set('defectTypeCode', opts.defectTypeCode);
  if (opts?.applicableOnly) params.set('applicableOnly', 'true');
  return pages<PolicyDiscoveryItem>(`/projects/${encodeURIComponent(project)}/repair-policies?${params}`, signal);
}

export function readRepairPolicyDraft(project: string, draftId: string, signal: AbortSignal): Promise<RepairPolicyView> {
  return request<RepairPolicyView>(
    `/projects/${encodeURIComponent(project)}/repair-policies/drafts/${encodeURIComponent(draftId)}`,
    {signal},
  );
}

export function createRepairPolicyDraft(
  project: string,
  input: RepairPolicyDefinitionInput,
  key: string,
): Promise<RepairPolicyView> {
  return writeJson<RepairPolicyView>(
    `/projects/${encodeURIComponent(project)}/repair-policies/drafts`,
    'POST',
    JSON.stringify(input),
    key,
  );
}

export function updateRepairPolicyDraft(
  project: string,
  draftId: string,
  input: RepairPolicyDefinitionInput,
  key: string,
  version: string,
): Promise<RepairPolicyView> {
  return writeJson<RepairPolicyView>(
    `/projects/${encodeURIComponent(project)}/repair-policies/drafts/${encodeURIComponent(draftId)}`,
    'PUT',
    JSON.stringify(input),
    key,
    version,
  );
}

export function publishRepairPolicyDraft(
  project: string,
  draftId: string,
  input: RepairPolicyReasonInput,
  key: string,
  version: string,
): Promise<RepairPolicyView> {
  return writeJson<RepairPolicyView>(
    `/projects/${encodeURIComponent(project)}/repair-policies/drafts/${encodeURIComponent(draftId)}/publish`,
    'POST',
    JSON.stringify(input),
    key,
    version,
  );
}

export function revokeRepairPolicyRevision(
  project: string,
  revisionId: string,
  input: RepairPolicyReasonInput,
  key: string,
  version: string,
): Promise<RepairPolicyView> {
  return writeJson<RepairPolicyView>(
    `/projects/${encodeURIComponent(project)}/repair-policies/revisions/${encodeURIComponent(revisionId)}/revoke`,
    'POST',
    JSON.stringify(input),
    key,
    version,
  );
}

export function readPackagePlanningDetail(
  project: string,
  packId: string,
  signal: AbortSignal,
): Promise<PackagePlanningDetail> {
  return request<PackagePlanningDetail>(`${repairPackagePath(project, packId)}/planning`, {signal});
}

export function updatePackagePlanning(
  project: string,
  packId: string,
  input: PackagePlanningInput,
  key: string,
  version: string,
): Promise<WebMetadataVersion> {
  return writeJson<WebMetadataVersion>(
    `${repairPackagePath(project, packId)}/planning`,
    'PUT',
    JSON.stringify(input),
    key,
    version,
  );
}

export function readItemPlanning(
  project: string,
  packId: string,
  itemId: string,
  signal: AbortSignal,
): Promise<ItemPlanningDetail> {
  return request<ItemPlanningDetail>(
    `${repairPackagePath(project, packId)}/items/${encodeURIComponent(itemId)}/planning`,
    {signal},
  );
}

export function updateItemPlanning(
  project: string,
  packId: string,
  itemId: string,
  input: ItemPlanningInput,
  key: string,
  version: string,
): Promise<WebMetadataVersion> {
  return writeJson<WebMetadataVersion>(
    `${repairPackagePath(project, packId)}/items/${encodeURIComponent(itemId)}/planning`,
    'PUT',
    JSON.stringify(input),
    key,
    version,
  );
}

export function confirmFinalRepair(
  path: string,
  reason: string,
  key: string,
  version: string,
): Promise<RepairItem> {
  return writeJson<RepairItem>(path + '/final-confirmation', 'POST', JSON.stringify({reason}), key, version);
}

export function cancelRepairItem(
  path: string,
  input: RepairCancellationInput,
  key: string,
  version: string,
): Promise<RepairLifecycleView> {
  return writeJson<RepairLifecycleView>(path + '/cancellations', 'POST', JSON.stringify(input), key, version);
}

export function createNormalRepairSuccessor(
  path: string,
  input: RepairNormalContinuationInput,
  key: string,
  version: string,
): Promise<RepairLifecycleView> {
  return writeJson<RepairLifecycleView>(path + '/normal-successors', 'POST', JSON.stringify(input), key, version);
}

export function requestRepairReview(
  path: string,
  input: RepairReviewRequestInput,
  key: string,
  version: string,
): Promise<RepairReviewRequestView> {
  return writeJson<RepairReviewRequestView>(path + '/review-requests', 'POST', JSON.stringify(input), key, version);
}

export async function readNotificationSupervisor(
  path: string,
  signal: AbortSignal,
): Promise<NotificationSupervisorView | null> {
  try {
    return await request<NotificationSupervisorView>(path + '/notification-supervisor', {signal});
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function setNotificationSupervisor(
  path: string,
  supervisorId: string,
  key: string,
  existingVersion?: string | null,
): Promise<NotificationSupervisorView> {
  const {requestToken} = await request<{requestToken: string}>('/auth/web/csrf');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-CSRF-TOKEN': requestToken,
    'Idempotency-Key': key,
  };
  if (existingVersion) headers['If-Match'] = '"' + existingVersion.replaceAll('"', '') + '"';
  else headers['If-None-Match'] = '*';
  return request<NotificationSupervisorView>(path + '/notification-supervisor', {
    method: 'PUT',
    body: JSON.stringify({supervisorId}),
    headers,
  });
}

export async function revokeNotificationSupervisor(
  path: string,
  key: string,
  version: string,
): Promise<void> {
  const {requestToken} = await request<{requestToken: string}>('/auth/web/csrf');
  await request<void>(path + '/notification-supervisor', {
    method: 'DELETE',
    headers: {
      'X-CSRF-TOKEN': requestToken,
      'Idempotency-Key': key,
      'If-Match': '"' + version.replaceAll('"', '') + '"',
    },
  });
}

export function readTemporarySafetyObligations(
  path: string,
  signal: AbortSignal,
): Promise<TemporarySafetyObligationSourcesView> {
  return request<TemporarySafetyObligationSourcesView>(path + '/temporary-safety-obligations', {signal});
}

export function createTemporarySafetyObligation(
  path: string,
  input: TemporarySafetyObligationInput,
  key: string,
  packageVersion: string,
): Promise<TemporarySafetyObligationSourcesView> {
  return writeJson<TemporarySafetyObligationSourcesView>(
    path + '/temporary-safety-obligations',
    'POST',
    JSON.stringify(input),
    key,
    packageVersion,
  );
}

export function readSafetyMeasureIds(path: string, signal: AbortSignal): Promise<CrewSafetyMeasureList> {
  return request<CrewSafetyMeasureList>(path + '/safety-measures', {signal});
}

export function readSafetyMeasure(
  path: string,
  measureId: string,
  signal: AbortSignal,
): Promise<RepairSafetyView> {
  return request<RepairSafetyView>(`${path}/safety-measures/${encodeURIComponent(measureId)}`, {signal});
}

export function createSafetyMeasure(
  path: string,
  input: RepairSafetyCreateInput,
  key: string,
  itemVersion: string,
): Promise<RepairSafetyView> {
  return writeJson<RepairSafetyView>(path + '/safety-measures', 'POST', JSON.stringify(input), key, itemVersion);
}

export function resolveSafetyMeasure(
  path: string,
  measureId: string,
  input: RepairSafetyResolveInput,
  key: string,
  measureVersion: string,
): Promise<RepairSafetyView> {
  return writeJson<RepairSafetyView>(
    `${path}/safety-measures/${encodeURIComponent(measureId)}/resolution`,
    'POST',
    JSON.stringify(input),
    key,
    measureVersion,
  );
}
