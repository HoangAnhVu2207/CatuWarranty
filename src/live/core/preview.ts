import {createContext,useContext} from 'react';

export type Capability = 'createProject'|'decideRoadGeometry'|'editRoadGeometryDrafts'|'produceRepairs'|'assignNormalRepair'|'reviewNormalRepair'|'approveRepair'|'confirmRepair'|'correctRepair'
  |'markNotificationRead'|'manageDrones'|'createExport'|'decideCase'|'managePersonnel'|'manageProject'|'manageLifecycle'|'manageAncillary'
  |'changeOwnPassword'|'manageRoadCoverage'|'retryAnalysis'|'retryVideoPreview'
  |'manageOffline'|'manageUrgentDuties'|'manageNotificationSupervisor'
  |'manageObservationGrants'|'reviewFieldObservations'|'reviewLateClaims'|'createSurveyPlan'|'assignSurveyTask'|'manageSurveyTask'|'reviewSurveyDataset'|'completeSurveyTask'|'completeSurveyPlan'|'postponeSurveyPlan'|'postponeSurveyOccurrence'
  |'manageFieldTasks'|'manageDefectsAndCandidates'|'managePmCases'|'manageRepairOperations'|'manageAiAndMembers';

export type PreviewConfig = {
  environment: 'docker'|'ubuntu'|'unknown';
  capabilities: Partial<Record<Capability,boolean>>;
};

export const readOnlyPreview: PreviewConfig = {environment:'unknown',capabilities:{}};
export const PreviewConfigContext = createContext(readOnlyPreview);
export const usePreviewConfig = () => useContext(PreviewConfigContext);

export async function loadPreviewConfig(signal:AbortSignal): Promise<PreviewConfig> {
  const response = await fetch('/api/preview-config',{signal,cache:'no-store'});
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return readOnlyPreview;
  const config: PreviewConfig = await response.json();
  return config.capabilities ? config : readOnlyPreview;
}
