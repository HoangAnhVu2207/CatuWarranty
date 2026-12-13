const guid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const project = `projects/${guid}`;
const repair = `${project}/repair-packages/${guid}/items/${guid}`;
const route = (method, path) => [method, new RegExp(`^/api/v1/${path}$`, 'i')];
const post = path => route('POST', path);

const sessionWrites = [
  post('auth/web/(login|logout|renew)'),
  post('auth/password-recovery-requests'),
];
const writes = {
  createProject: [post('projects(/handover-upload-intents)?'), post(`uploads/${guid}/(part-urls|complete)`)],
  decideRoadGeometry: [
    post(`${project}/road-geometry-drafts/${guid}/(preview|confirm|reject)`),
    post(`${project}/road-sections/${guid}/geometry-drafts/${guid}/(preview|confirm|reject)`),
  ],
  editRoadGeometryDrafts: [
    post(`${project}/road-geometry-drafts`),
    route('PUT', `${project}/road-geometry-drafts/${guid}`),
    post(`${project}/road-geometry-drafts/${guid}/submit`),
    post(`${project}/road-sections`),
    post(`${project}/road-sections/${guid}/versions`),
    post(`${project}/road-sections/${guid}/geometry-drafts`),
    route('PUT', `${project}/road-sections/${guid}/geometry-drafts/${guid}`),
    post(`${project}/road-sections/${guid}/versions/${guid}/segment-sets(/preview)?`),
    route('PUT', `${project}/road-sections/${guid}/versions/${guid}/segment-sets/${guid}`),
    post(`${project}/road-sections/${guid}/versions/${guid}/segment-sets/${guid}/publish`),
    post(`${project}/crs-profiles`),
    post(`${project}/route-systems`),
    post(`${project}/route-versions/${guid}/segment-sets/${guid}/pavement-plans`),
    post(`${project}/pavement-layouts/as-built`),
    post(`${project}/geometry-map-publications`),
    post(`${project}/geometry-location-impacts`),
    post(`${project}/geometry-location-impacts/${guid}/decisions`),
  ],
  produceRepairs: [post(`${project}/repair-packages`), post(`${project}/repair-packages/${guid}/items`)],
  assignNormalRepair: [post(`${repair}/assign`)],
  reviewNormalRepair: [post(`${repair}/tasks/${guid}/attempts/reviews`)],
  approveRepair: [post(`${repair}/approve`)],
  confirmRepair: [post(`${repair}/final-confirmation`)],
  correctRepair: [post(`${repair}/corrections`)],
  markNotificationRead: [post(`notifications/${guid}/read`), post('notifications/read-batch')],
  manageDrones: [post('drones'), route('PATCH', `drones/${guid}`)],
  createExport: [post(`${project}/exports`)],
  decideCase: [post(`cases/${guid}/(triage|routing-decisions)`)],
  manageProject: [route('PUT', `${project}(/locality|/primary-project-manager)?`), post(`${project}/warranties`)],
  manageRoadCoverage: [post(`${project}/(road-coverage|handover-documents)`), post('uploads'),
    post(`uploads/${guid}/(part-urls|complete)`)],
  manageLifecycle: [
    post(`${project}/lifecycle/(construction-confirmations|construction-declarations|recurrences|defect-closures|operational-closures|obligation-transfers|obligation-transfer-acceptances|renewed-handling-scope)`),
    post(`${project}/clocks/${guid}/(extensions|appointments)`),
  ],
  manageAncillary: [
    post('catalog/defect-types/admin'),
    route('PUT', 'catalog/defect-types/admin/[a-z0-9_-]{1,80}'),
    route('PUT', `${project}/retention/files/${guid}/basis`),
    post(`${project}/retention/evaluations`),
    post('retention/holds'),
    post(`retention/holds/${guid}/release`),
    post(`${project}/defect-statistics`),
  ],
  managePersonnel: [
    route('PATCH', `users/${guid}`),
    route('PUT', `users/${guid}/organization`),
    route('PATCH', `users/${guid}/phone-number`),
    post(`users/${guid}/password-reset`),
    post('invitations'),
    route('PUT', 'profile'),
    route('PATCH', 'me/phone-number'),
  ],
  changeOwnPassword: [post('auth/change-password')],
  retryAnalysis: [post(`processing-jobs/${guid}/retry`)],
  retryVideoPreview: [post(`files/${guid}/preview/retry`)],
  manageObservationGrants: [
    post(`${project}/field-inspection-tasks/${guid}/observation-grants`),
    post(`${project}/field-inspection-tasks/${guid}/observation-grants/${guid}/revoke`),
  ],
  createSurveyPlan: [
    post(`${project}/survey-plans`),
    post(`${project}/road-sections/${guid}/survey-plans`),
    post(`${project}/road-sections/${guid}/survey-requests`),
  ],
  assignSurveyTask: [post(`${project}/survey-tasks`)],
  manageSurveyTask: ['reassign', 'cancel', 'supplements'].map(command => post(`survey-tasks/${guid}/${command}`)),
  completeSurveyTask: [post(`survey-tasks/${guid}/complete`)],
  completeSurveyPlan: [post(`survey-plans/${guid}/complete`)],
  reviewSurveyDataset: [post(`datasets/${guid}/assessments`)],
  postponeSurveyPlan: [post(`survey-plans/${guid}/postpone`)],
  postponeSurveyOccurrence: [post(`survey-plans/${guid}/occurrences/${guid}/postpone`)],
  reviewLateClaims: [post(`${repair}/tasks/${guid}/late-claims/${guid}/decisions`)],
  reviewFieldObservations: [post(`${project}/field-observations/${guid}/decisions`)],
  manageOffline: [
    post(`${project}/offline/grants`),
    post(`${project}/offline/grants/${guid}/revoke`),
    post(`${project}/offline/packages/prepare`),
    post(`${project}/offline/artifacts`),
    post(`${project}/offline/devices`),
    post(`${project}/offline/devices/${guid}/revoke`),
    post(`${project}/offline/sync`),
    post(`${project}/offline/import`),
    post(`${project}/offline/starts/reconcile`),
  ],
  manageUrgentDuties: [
    post(`${project}/receiving-requests/${guid}/ack`),
    post(`${project}/receiving-requests/${guid}/appointment`),
  ],
  manageNotificationSupervisor: [
    route('PUT', `${repair}/notification-supervisor`),
    route('DELETE', `${repair}/notification-supervisor`),
  ],
  manageFieldTasks: [
    post(`${project}/field-inspection-tasks`),
    post(`${project}/field-inspection-tasks/${guid}/(assign|reassign|cancel|reviews|location-impact-decisions|evidence-reuse)`),
  ],
  manageDefectsAndCandidates: [
    post(`${project}/candidate-decisions`),
    post(`${project}/defects/${guid}/(assessments|verification-decisions|publications)`),
    post(`${project}/publications/${guid}/withdraw`),
  ],
  managePmCases: [
    post(`cases/${guid}/(report-links|report-splits|conclusions|publications)`),
    post(`${project}/reports/${guid}/matching-location`),
  ],
  manageRepairOperations: [
    post(`${repair}/(cancellations|normal-successors|review-requests|temporary-safety-obligations|safety-measures)`),
    post(`${repair}/safety-measures/${guid}/resolution`),
    route('PUT', `${project}/repair-packages/${guid}/planning`),
    route('PUT', `${repair}/planning`),
    post(`${project}/repair-policies/drafts`),
    route('PUT', `${project}/repair-policies/drafts/${guid}`),
    post(`${project}/repair-policies/drafts/${guid}/publish`),
    post(`${project}/repair-policies/revisions/${guid}/revoke`),
  ],
  manageAiAndMembers: [
    post(`${project}/baseline-selections`),
    post(`${project}/ai-videos/${guid}/telemetry-revisions`),
    post('processing-jobs'),
    post(`${project}/validation-runs`),
    post(`${project}/ai-mock-runs`),
    post(`${project}/labels`),
    post(`${project}/labels/${guid}/revisions`),
    post(`labels/${guid}/review`),
    post(`${project}/members`),
  ],
};

export function supervisorPreviewConfig(environment, demo = false, readOnly = false) {
  if ((environment !== 'docker' && environment !== 'ubuntu') || (demo && environment !== 'ubuntu')) {
    throw Error('Chọn docker, ubuntu hoặc ubuntu --demo.');
  }
  const capabilities = Object.fromEntries(Object.keys(writes).map(name => [
    name, !readOnly,
  ]));
  return {environment, capabilities};
}

export function allowsWrite(capabilities, method, path) {
  const matches = ([allowedMethod, pattern]) => method === allowedMethod && pattern.test(path);
  return sessionWrites.some(matches) || Object.entries(writes).some(([name, routes]) =>
    capabilities[name] && routes.some(matches));
}
