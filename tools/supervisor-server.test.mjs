import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer, get} from 'node:http';
import test from 'node:test';
import {startSupervisorPreview} from './supervisor-server.mjs';

const host = '127.0.0.1';
const id = 'caf00001-1111-2222-3333-444455556666';
const outsideId = 'caf00002-1111-2222-3333-444455556666';
const api = '/api/v1';
const auth = `${api}/auth/web`;
const project = `${api}/projects/${id}`;
const geometry = `${project}/road-geometry-drafts/${id}`;
const sectionGeometry = `${project}/road-sections/${id}/geometry-drafts/${id}`;
const repair = `${project}/repair-packages/${id}/items/${id}`;
const upload = `${api}/uploads/${id}`;

const workflowWrites = [
  ['POST', `${api}/projects`],
  ['POST', `${api}/projects/handover-upload-intents`],
  ['POST', `${upload}/part-urls`],
  ['POST', `${upload}/complete`],
  ['POST', `${geometry}/preview`],
  ['POST', `${project}/road-geometry-drafts`],
  ['PUT', geometry],
  ['POST', `${geometry}/confirm`],
  ['POST', `${geometry}/reject`],
  ['POST', `${geometry}/submit`],
  ['POST', `${sectionGeometry}/preview`],
  ['POST', `${sectionGeometry}/confirm`],
  ['POST', `${sectionGeometry}/reject`],
  ['POST', `${repair}/approve`],
  ['POST', `${repair}/assign`],
  ['POST', `${repair}/tasks/${id}/attempts/reviews`],
  ['POST', `${repair}/final-confirmation`],
];
const dockerWrites = [
  ['POST', `${project}/repair-packages`],
  ['POST', `${project}/repair-packages/${id}/items`],
  ['POST', `${repair}/corrections`],
  ['POST', `${api}/notifications/${id}/read`],
  ['POST', `${api}/drones`],
  ['PATCH', `${api}/drones/${id}`],
  ['POST', `${project}/exports`],
  ['POST', `${api}/cases/${id}/triage`],
  ['POST', `${api}/cases/${id}/routing-decisions`],
  ['PATCH', `${api}/users/${id}`],
  ['PUT', `${api}/users/${id}/organization`],
  ['PATCH', `${api}/users/${id}/phone-number`],
  ['POST', `${api}/users/${id}/password-reset`],
  ['POST', `${api}/invitations`],
  ['PUT', `${api}/profile`],
  ['PATCH', `${api}/me/phone-number`],
  ['PUT', project],
  ['PUT', `${project}/locality`],
  ['PUT', `${project}/primary-project-manager`],
  ['POST', `${project}/warranties`],
  ['POST', `${project}/handover-documents`],
  ['POST', `${project}/road-coverage`],
  ['POST', `${project}/lifecycle/construction-confirmations`],
  ['POST', `${project}/lifecycle/defect-closures`],
  ['POST', `${project}/lifecycle/operational-closures`],
  ['POST', `${project}/lifecycle/obligation-transfers`],
  ['POST', `${project}/lifecycle/obligation-transfer-acceptances`],
  ['POST', `${project}/lifecycle/renewed-handling-scope`],
  ['POST', `${project}/clocks/${id}/extensions`],
  ['POST', `${project}/clocks/${id}/appointments`],
  ['POST', `${api}/catalog/defect-types/admin`],
  ['PUT', `${api}/catalog/defect-types/admin/T17_FIXTURE`],
  ['PUT', `${project}/retention/files/${id}/basis`],
  ['POST', `${project}/retention/evaluations`],
  ['POST', `${api}/retention/holds`],
  ['POST', `${api}/retention/holds/${id}/release`],
  ['POST', `${project}/defect-statistics`],
  ['POST', `${api}/auth/change-password`],
  ['POST', `${api}/processing-jobs/${id}/retry`],
  ['POST', `${api}/files/${id}/preview/retry`],
  ['POST', `${project}/field-inspection-tasks/${id}/observation-grants`],
  ['POST', `${project}/field-inspection-tasks/${id}/observation-grants/${id}/revoke`],
  ['POST', `${project}/field-observations/${id}/decisions`],
  ['POST', `${project}/survey-plans`],
  ['POST', `${project}/survey-tasks`],
  ['POST', `${api}/survey-tasks/${id}/reassign`],
  ['POST', `${api}/survey-tasks/${id}/cancel`],
  ['POST', `${api}/survey-tasks/${id}/supplements`],
  ['POST', `${api}/survey-plans/${id}/complete`],
  ['POST', `${api}/survey-plans/${id}/postpone`],
  ['POST', `${api}/survey-plans/${id}/occurrences/${id}/postpone`],
  ['POST', `${repair}/tasks/${id}/late-claims/${id}/decisions`],
  ['POST', `${project}/offline/grants`],
  ['POST', `${project}/offline/grants/${id}/revoke`],
  ['POST', `${project}/offline/packages/prepare`],
  ['POST', `${project}/offline/artifacts`],
  ['POST', `${project}/receiving-requests/${id}/ack`],
  ['POST', `${project}/receiving-requests/${id}/appointment`],
  ['PUT', `${repair}/notification-supervisor`],
  ['DELETE', `${repair}/notification-supervisor`],
  ['POST', `${project}/field-inspection-tasks`],
  ['POST', `${project}/field-inspection-tasks/${id}/assign`],
  ['POST', `${project}/field-inspection-tasks/${id}/reassign`],
  ['POST', `${project}/field-inspection-tasks/${id}/cancel`],
  ['POST', `${project}/field-inspection-tasks/${id}/reviews`],
  ['POST', `${project}/field-inspection-tasks/${id}/location-impact-decisions`],
  ['POST', `${project}/field-inspection-tasks/${id}/evidence-reuse`],
  ['POST', `${project}/candidate-decisions`],
  ['POST', `${project}/defects/${id}/assessments`],
  ['POST', `${project}/defects/${id}/verification-decisions`],
  ['POST', `${project}/defects/${id}/publications`],
  ['POST', `${project}/publications/${id}/withdraw`],
  ['POST', `${api}/cases/${id}/report-links`],
  ['POST', `${api}/cases/${id}/report-splits`],
  ['POST', `${api}/cases/${id}/conclusions`],
  ['POST', `${api}/cases/${id}/publications`],
  ['POST', `${project}/reports/${id}/matching-location`],
  ['POST', `${repair}/cancellations`],
  ['POST', `${repair}/normal-successors`],
  ['POST', `${repair}/review-requests`],
  ['POST', `${repair}/temporary-safety-obligations`],
  ['POST', `${repair}/safety-measures`],
  ['POST', `${repair}/safety-measures/${id}/resolution`],
  ['PUT', `${project}/repair-packages/${id}/planning`],
  ['PUT', `${repair}/planning`],
  ['POST', `${project}/repair-policies/drafts`],
  ['PUT', `${project}/repair-policies/drafts/${id}`],
  ['POST', `${project}/repair-policies/drafts/${id}/publish`],
  ['POST', `${project}/repair-policies/revisions/${id}/revoke`],
  ['POST', `${project}/crs-profiles`],
  ['POST', `${project}/route-systems`],
  ['POST', `${project}/route-versions/${id}/segment-sets/${id}/pavement-plans`],
  ['POST', `${project}/pavement-layouts/as-built`],
  ['POST', `${project}/geometry-map-publications`],
  ['POST', `${project}/geometry-location-impacts`],
  ['POST', `${project}/geometry-location-impacts/${id}/decisions`],
  ['POST', `${project}/road-sections/${id}/survey-requests`],
  ['POST', `${project}/baseline-selections`],
  ['POST', `${project}/ai-videos/${id}/telemetry-revisions`],
  ['POST', `${api}/processing-jobs`],
  ['POST', `${project}/validation-runs`],
  ['POST', `${project}/ai-mock-runs`],
  ['POST', `${project}/labels`],
  ['POST', `${project}/labels/${id}/revisions`],
  ['POST', `${api}/labels/${id}/review`],
  ['POST', `${project}/members`],
  ['POST', `${project}/offline/devices/${id}/revoke`],
  ['POST', `${project}/offline/sync`],
  ['POST', `${project}/offline/import`],
  ['POST', `${project}/offline/starts/reconcile`],
];

async function start(t, environment, demo = false, readOnly = false) {
  const calls = [];
  const upstream = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push({method: req.method, path: req.url, headers: req.headers, body: Buffer.concat(chunks).toString()});

    if (req.url === `${auth}/csrf`) {
      res.setHeader('Set-Cookie', [
        '__Host-RoadGuardCsrf=test-csrf-cookie; Path=/; Secure; HttpOnly',
        'unrelated=test-cookie; Path=/; Secure',
      ]);
    }
    if (req.url.endsWith('/confirm') && !req.url.startsWith(auth)) {
      const problem = !req.headers.cookie ? [401, 'auth_unauthorized']
        : req.headers['x-csrf-token'] !== 'test-csrf-token' ? [403, 'csrf_failed']
        : req.url.includes(outsideId) ? [403, 'project_scope_denied'] : null;
      if (problem) {
        const [status, code] = problem;
        res.writeHead(status, {'Content-Type': 'application/problem+json', 'X-Correlation-Id': 'test-correlation'});
        return res.end(JSON.stringify({status, code}));
      }
    }
    res.writeHead(204).end();
  });
  upstream.listen(0, host);
  await once(upstream, 'listening');
  const closeUpstream = () => new Promise((resolve, reject) => upstream.close(error => error ? reject(error) : resolve()));
  t.after(() => upstream.listening && closeUpstream());

  const target = `http://${host}:${upstream.address().port}`;
  const preview = await startSupervisorPreview(environment, demo, {host, port: 0, target, readOnly});
  t.after(() => preview.close());
  return {origin: `http://${host}:${preview.httpServer.address().port}`, calls, closeUpstream};
}

const sessionHeaders = {'Cookie': '__Host-RoadGuardSupSession=test-session', 'X-CSRF-TOKEN': 'test-csrf-token'};

for (const [environment, demo, readOnly, enabled] of [
  ['docker', false, false, true],
  ['ubuntu', false, false, true],
  ['ubuntu', true, false, true],
  ['ubuntu', false, true, false],
]) {
  const label = readOnly ? 'ubuntu read-only' : demo ? 'ubuntu demo' : environment;

  test(`${label} advertises the same capabilities it enforces`, async t => {
    const {origin, calls} = await start(t, environment, demo, readOnly);
    const config = await fetch(`${origin}/api/preview-config`);
    assert.equal(config.status, 200);
    assert.match(config.headers.get('content-type'), /^application\/json\b/);
    assert.equal(config.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await config.json(), {
      environment,
      capabilities: {
        createProject: enabled,
        decideRoadGeometry: enabled,
        editRoadGeometryDrafts: enabled,
        produceRepairs: enabled,
        assignNormalRepair: enabled,
        reviewNormalRepair: enabled,
        approveRepair: enabled,
        confirmRepair: enabled,
        correctRepair: enabled,
        markNotificationRead: enabled,
        manageDrones: enabled,
        createExport: enabled,
        decideCase: enabled,
        managePersonnel: enabled,
        manageProject: enabled,
        manageRoadCoverage: enabled,
        manageLifecycle: enabled,
        manageAncillary: enabled,
        changeOwnPassword: enabled,
        retryAnalysis: enabled,
        retryVideoPreview: enabled,
        manageObservationGrants: enabled,
        reviewFieldObservations: enabled,
        createSurveyPlan: enabled,
        assignSurveyTask: enabled,
        manageSurveyTask: enabled,
        reviewSurveyDataset: enabled,
        completeSurveyTask: enabled,
        completeSurveyPlan: enabled,
        postponeSurveyPlan: enabled,
        postponeSurveyOccurrence: enabled,
        reviewLateClaims: enabled,
        manageOffline: enabled,
        manageUrgentDuties: enabled,
        manageNotificationSupervisor: enabled,
        manageFieldTasks: enabled,
        manageDefectsAndCandidates: enabled,
        managePmCases: enabled,
        manageRepairOperations: enabled,
        manageAiAndMembers: enabled,
      },
    });
    assert.equal(calls.length, 0);

    const read = await fetch(`${origin}${api}/projects?limit=2`);
    assert.equal(read.status, 204);
    assert.equal(calls.at(-1).path, `${api}/projects?limit=2`);

    for (const path of [`${auth}/login`, `${auth}/renew`, `${auth}/logout`, `${api}/auth/password-recovery-requests`]) {
      const response = await fetch(`${origin}${path}`, {method: 'POST', headers: {Origin: origin}});
      assert.equal(response.status, 204, path);
      assert.equal(calls.at(-1).path, path);
    }

    for (const routes of [workflowWrites, dockerWrites]) {
      for (const [method, path] of routes) {
        const prevCalls = calls.length;
        const response = await fetch(`${origin}${path}`, {method, headers: {...sessionHeaders, Origin: origin}});
        assert.equal(response.status, enabled ? 204 : 403, `${method} ${path}`);
        assert.equal(calls.length, prevCalls + Number(enabled), `${method} ${path} forwarding`);
      }
    }

    for (const path of [`${api}/auth/forced-password-change`, `${api}/invitations/preview`, `${api}/offline/uploads`]) {
      const prevCalls = calls.length;
      const response = await fetch(`${origin}${path}`, {method: 'POST', headers: {...sessionHeaders, Origin: origin}});
      assert.equal(response.status, 403, path);
      assert.equal(calls.length, prevCalls, `${path} forwarding`);
    }
  });
}

test('forwards only same-project PDF upload intents for Docker coverage', async t => {
  const {origin, calls} = await start(t, 'docker');
  const intent = {
    purpose: 'DOCUMENT', projectId: id, targetId: id, mediaType: 'application/pdf',
    fileName: 'demo.pdf', sizeBytes: 10, checksumSha256: 'a'.repeat(64),
  };
  const postIntent = (value, contentType = 'application/json') => fetch(`${origin}${api}/uploads`, {
    method: 'POST', headers: {...sessionHeaders, Origin: origin, 'Content-Type': contentType}, body: value,
  });
  for (const attempted of [
    {...intent, targetId: outsideId},
    {...intent, purpose: 'ROUTE_SOURCE'},
    {...intent, mediaType: 'image/png'},
    {...intent, extra: true},
    {...intent, fileName: 'a'.repeat(4500)},
  ]) assert.equal((await postIntent(JSON.stringify(attempted))).status, 403);
  assert.equal((await postIntent('{"purpose":')).status, 403);
  assert.equal((await postIntent(JSON.stringify(intent), 'text/plain')).status, 403);
  assert.equal(calls.length, 0);

  for (const purpose of ['DOCUMENT', 'MAINTENANCE_BASIS']) {
    const body = JSON.stringify({...intent, purpose});
    assert.equal((await postIntent(body)).status, 204);
    assert.equal(calls.at(-1).body, body);
    assert.equal(calls.at(-1).headers.cookie, '__Host-RoadGuardSession=test-session');
  }
});

test('blocks off-origin, wrong-method and unlisted requests before they reach the upstream', async t => {
  const {origin, calls} = await start(t, 'ubuntu', true);
  for (const [method, path, headers] of [
    ['POST', `${geometry}/confirm`, {}],
    ['POST', `${geometry}/confirm`, {Origin: 'https://other.example'}],
    ['GET', '/api/preview-config', {Origin: 'https://other.example'}],
    ['GET', `${api}/profile`, {'Sec-Fetch-Site': 'same-site'}],
    ['GET', `${api}/profile`, {'Sec-Fetch-Site': 'cross-site'}],
    ['PATCH', `${geometry}/confirm`, {Origin: origin}],
    ['POST', `${api}/internal/processing-jobs/${id}/results`, {Origin: origin}],
    ['PATCH', `${repair}/assign`, {Origin: origin}],
    ['POST', `${repair}/tasks/${id}/attempts/supplements`, {Origin: origin}],
    ['POST', `${api}/projects/not-a-guid/road-geometry-drafts/${id}/confirm`, {Origin: origin}],
    ['POST', `${upload}/cancel`, {Origin: origin}],
    ['POST', `${api}/uploads`, {Origin: origin}],
    ['POST', '/api/preview-config', {Origin: origin}],
  ]) {
    const response = await fetch(`${origin}${path}`, {method, headers});
    assert.equal(response.status, 403, `${method} ${path} ${JSON.stringify(headers)}`);
  }
  const unrecognizedHostStatus = await new Promise((resolve, reject) => {
    get(`${origin}${api}/profile`, {headers: {Host: 'unrecognized.example'}}, response => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(unrecognizedHostStatus, 403);
  assert.deepEqual(calls, []);
});

test('forwards the session, CSRF, replay and version inputs required by the backend', async t => {
  const {origin, calls} = await start(t, 'ubuntu', true);
  const csrf = await fetch(`${origin}${auth}/csrf`, {
    headers: {Cookie: '__Host-RoadGuardSession=test-studio; __Host-RoadGuardSupSession=test-session'},
  });
  assert.deepEqual(csrf.headers.getSetCookie(), ['__Host-RoadGuardSupCsrf=test-csrf-cookie; Path=/; Secure; HttpOnly']);
  assert.equal(calls.at(-1).headers.cookie, '__Host-RoadGuardSession=test-session');

  const response = await fetch(`${origin}${geometry}/confirm`, {
    method: 'POST',
    headers: {
      ...sessionHeaders,
      Origin: origin,
      Authorization: 'Bearer ignored-test-credential',
      'Idempotency-Key': 'test-replay-id',
      'If-Match': '"AAAAAAAAAAA="',
      'Content-Type': 'application/json',
    },
    body: '{"reason":"test"}',
  });
  assert.equal(response.status, 204);
  const sent = calls.at(-1);
  assert.equal(sent.path, `${geometry}/confirm`);
  assert.equal(sent.body, '{"reason":"test"}');
  assert.equal(sent.headers.cookie, '__Host-RoadGuardSession=test-session');
  assert.equal(sent.headers.authorization, undefined);
  assert.equal(sent.headers.origin, origin);
  assert.equal(sent.headers['x-csrf-token'], 'test-csrf-token');
  assert.equal(sent.headers['idempotency-key'], 'test-replay-id');
  assert.equal(sent.headers['if-match'], '"AAAAAAAAAAA="');
});

test('preserves backend responses for absent session, invalid CSRF and project scope', async t => {
  const {origin} = await start(t, 'ubuntu', true);
  for (const [path, headers, status, code] of [
    [`${geometry}/confirm`, {'X-CSRF-TOKEN': 'test-csrf-token'}, 401, 'auth_unauthorized'],
    [`${geometry}/confirm`, {...sessionHeaders, 'X-CSRF-TOKEN': 'invalid'}, 403, 'csrf_failed'],
    [`${api}/projects/${outsideId}/road-geometry-drafts/${id}/confirm`, sessionHeaders, 403, 'project_scope_denied'],
  ]) {
    const response = await fetch(`${origin}${path}`, {method: 'POST', headers: {...headers, Origin: origin}});
    assert.equal(response.status, status);
    assert.match(response.headers.get('content-type'), /^application\/problem\+json\b/);
    assert.equal(response.headers.get('x-correlation-id'), 'test-correlation');
    assert.deepEqual(await response.json(), {status, code});
  }
});

test('returns a connection problem when the backend is unavailable', async t => {
  const {origin, closeUpstream} = await start(t, 'ubuntu');
  await closeUpstream();
  const response = await fetch(`${origin}${api}/profile`);
  assert.equal(response.status, 502);
  assert.match(response.headers.get('content-type'), /^application\/problem\+json\b/);
  assert.equal((await response.json()).code, 'preview_upstream_unavailable');
});
