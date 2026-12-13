import {useMemo, useState} from 'react';
import {SurveyPlanComplete} from './SurveyPlanComplete';
import {SurveyPlanPostpone} from './SurveyPlanPostpone';
import {SurveyTaskAssign} from './SurveyTaskAssign';
import {SurveyTaskActions} from './SurveyTaskActions';
import {SurveyDatasetReview} from './SurveyDatasetReview';
import {surveyBands} from './SurveyScopeFields';
import {ArrowLeft, ArrowRight, CalendarClock, Film, Layers, MapPin, Plane} from 'lucide-react';
import {useResource} from '../../core/resource';
import {duplicatedPrefixes, formatDateTime, statusLabel} from '../../core/labels';
import {DeadlinePill, ShortId, StatusPill} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {
  listProjectMembers,
  listSurveyTaskDatasets,
  readSurveyPlan,
  readSurveyTask,
  readSurveyTaskWorkPackage,
} from './Survey.api';
import type {SurveyPlanDetail, SurveyTaskDetail} from './Survey.types';
import './SurveyDetail.scss';

export interface PmSurveyTaskDetailProps {
  projectId: string;
  taskId: string;
  /** Verified selected project label from host (wraps wholly without truncation). */
  projectName?: string;
  /** Ordinary href back to the parent survey list (owned by Codex host). */
  backHref?: string;
  /** Optional href builder for documented related tasks (parentTaskId / supplementTaskId). */
  getTaskHref?: (relatedTaskId: string, projectId: string) => string;
  /** Optional href builder for documented task datasets. */
  getDatasetHref?: (datasetId: string, projectId: string) => string;
  datasetId?: string;
  datasetBackHref?: string;
}

export interface PmSurveyPlanDetailProps {
  projectId: string;
  planId: string;
  /** Optional occurrence ID within this plan. */
  occurrenceId?: string;
  /** Verified selected project label from host (wraps wholly without truncation). */
  projectName?: string;
  /** Ordinary href back to the parent survey list (owned by Codex host). */
  backHref?: string;
  /** Optional href builder for navigating to a specific occurrence within this plan. */
  getOccurrenceHref?: (occurrenceId: string, planId: string, projectId: string) => string;
  getTaskHref?: (taskId: string, projectId: string) => string;
}

const SUPPLEMENT_STATUSES = new Set([
  'NEEDS_SUPPLEMENT',
  'SUPPLEMENT_REQUIRED',
  'PENDING_SUPPLEMENT',
  'CHANGES_REQUESTED',
  'REJECTED',
]);

function surveyTypeText(type?: string | null): string {
  switch ((type ?? '').toUpperCase()) {
    case 'BASELINE':
      return 'Khảo sát cơ sở';
    case 'PERIODIC':
      return 'Khảo sát định kỳ';
    case 'AD_HOC':
      return 'Khảo sát bổ sung';
    default:
      return 'Nhiệm vụ khảo sát';
  }
}

function normalizeStatusText(code?: string | null): string {
  const upper = (code ?? '').toUpperCase();
  if (upper === 'POSTPONED') return 'Đã hoãn';
  return statusLabel(code ?? undefined);
}

function statusTone(code?: string | null): 'ok' | 'wait' | 'issue' | 'neutral' {
  const upper = (code ?? '').toUpperCase();
  if (SUPPLEMENT_STATUSES.has(upper)) return 'issue';
  if (upper === 'COMPLETED' || upper === 'APPROVED' || upper === 'CONFIRMED' || upper === 'VERIFIED') return 'ok';
  if (upper === 'SUBMITTED' || upper === 'POSTPONED') return 'wait';
  return 'neutral';
}

export function PmSurveyTaskDetail({
  projectId,
  taskId,
  projectName,
  backHref,
  getTaskHref,
  getDatasetHref,
  datasetId,
  datasetBackHref,
}: PmSurveyTaskDetailProps) {
  const taskState = useResource(
    projectId && taskId ? `pm-survey-task:${projectId}:${taskId}` : '',
    signal => readSurveyTask(projectId, taskId, signal),
  );
  const workPackageState = useResource(
    projectId && taskId ? `pm-survey-task-wp:${projectId}:${taskId}` : '',
    signal => readSurveyTaskWorkPackage(projectId, taskId, signal),
  );
  const datasetsState = useResource(
    projectId && taskId ? `pm-survey-task-datasets:${projectId}:${taskId}` : '',
    signal => listSurveyTaskDatasets(projectId, taskId, signal),
  );
  const membersState = useResource(
    projectId ? `pm-survey-members:${projectId}` : '',
    signal => listProjectMembers(projectId, signal),
  );

  const [updatedTask, setUpdatedTask] = useState<SurveyTaskDetail>();
  const task = updatedTask?.id === taskId && updatedTask.projectId === projectId ? updatedTask : taskState.data;
  const taskProjectId = (task as {projectId?: string} | undefined)?.projectId;
  const taskWrongProject = Boolean(taskProjectId && taskProjectId.toLowerCase() !== projectId.toLowerCase());
  const [updatedDataset, setUpdatedDataset] = useState<{id: string; assessmentId: string}>();
  const datasets = useMemo(() => (datasetsState.data ?? []).map(row =>
    row.id === updatedDataset?.id ? {...row, assessmentId: updatedDataset.assessmentId} : row),
  [datasetsState.data, updatedDataset]);
  const datasetDupPrefixes = useMemo(() => duplicatedPrefixes(datasets.map(d => d.id)), [datasets]);

  const operatorName = useMemo(() => {
    if (!task?.operatorId || !membersState.data) return undefined;
    return membersState.data.find(m => m.userId === task.operatorId)?.displayName;
  }, [task?.operatorId, membersState.data]);

  const resolvedProjectName = projectName?.trim() || task?.projectName?.trim() || '';
  const settled = Boolean(!projectId.trim() || !taskId.trim() || taskState.data !== undefined || taskState.error);

  if (!projectId.trim() || !taskId.trim()) {
    return (
      <section className="stack pmSurveyDetail" data-route-ready="true">
        <EmptyState title="Thiếu thông tin dự án hoặc nhiệm vụ khảo sát.">
          {backHref && (
            <a className="secondary pmSurveyDetailBack" href={backHref}>
              <ArrowLeft size={15} aria-hidden="true"/>
              <span>Quay lại danh sách khảo sát</span>
            </a>
          )}
        </EmptyState>
      </section>
    );
  }

  if (datasetId && task && !taskWrongProject) {
    const dataset = datasets.find(row => row.id === datasetId);
    return <section className="stack pmSurveyDetail" data-route-ready={String(Boolean(datasetsState.data || datasetsState.error))}>
      <div><a className="secondary pmSurveyDetailBack" href={datasetBackHref}>Quay lại nhiệm vụ</a></div>
      <ResourceState state={datasetsState} loading="Đang tải danh sách lượt nộp…"/>
      {dataset ? <SurveyDatasetReview key={dataset.id} task={task} dataset={dataset} getTaskHref={getTaskHref} onChanged={assessmentId => setUpdatedDataset({id: dataset.id, assessmentId})} onTaskChanged={setUpdatedTask}/>
        : datasetsState.data && <EmptyState title="Không tìm thấy lượt nộp trong nhiệm vụ này."/>}
    </section>;
  }

  return (
    <section
      className="stack pmSurveyDetail"
      aria-label="Chi tiết nhiệm vụ khảo sát"
      data-route-ready={settled ? 'true' : 'false'}
    >
      <header className="pmSurveyDetailHeader">
        {backHref && (
          <a className="secondary pmSurveyDetailBack" href={backHref}>
            <ArrowLeft size={15} aria-hidden="true"/>
            <span>Quay lại danh sách</span>
          </a>
        )}
        <div className="pmSurveyDetailTitleBlock">
          <h1>
            <Plane size={22} aria-hidden="true"/>
            <span>{task ? surveyTypeText(task.surveyType) : 'Chi tiết nhiệm vụ khảo sát'}</span>
          </h1>
          {resolvedProjectName && (
            <p className="pmSurveyDetailProjectName">{resolvedProjectName}</p>
          )}
        </div>
      </header>

      <ResourceState state={taskState} loading="Đang tải chi tiết nhiệm vụ khảo sát…"/>

      {task && taskWrongProject && (
        <EmptyState title="Nhiệm vụ khảo sát không thuộc dự án đang chọn.">
          {backHref && (
            <a className="secondary pmSurveyDetailBack" href={backHref}>
              <ArrowLeft size={15} aria-hidden="true"/>
              <span>Quay lại danh sách khảo sát</span>
            </a>
          )}
        </EmptyState>
      )}

      {task && !taskWrongProject && (
        <>
          <article className="pmSurveyDetailCard" data-scroll-anchor={`survey-task-detail-${task.id}`}>
            <header className="pmSurveyDetailCardHead">
              <h2>Thông tin nhiệm vụ</h2>
              <StatusPill tone={statusTone(task.status)}>
                {normalizeStatusText(task.status)}
              </StatusPill>
            </header>

            <div className="pmSurveyDetailHighlight">
              {task.dueAt ? (
                <DeadlinePill at={task.dueAt} status={task.status} prefix="Hạn nộp"/>
              ) : (
                <span className="pmSurveyDetailMuted">Chưa đặt hạn nộp</span>
              )}
              <span className="pmSurveyDetailCode">
                Mã nhiệm vụ <ShortId value={task.id} label="mã nhiệm vụ" compact/>
              </span>
            </div>

            <dl className="pmSurveyDetailFacts">
              <div>
                <dt>Mã nhiệm vụ đầy đủ</dt>
                <dd className="pmSurveyDetailMono">
                  <ShortId value={task.id} label="mã nhiệm vụ"/>
                </dd>
              </div>
              <div>
                <dt>Người điều khiển</dt>
                <dd className="pmSurveyDetailWrap">
                  {operatorName ? (
                    <span>{operatorName}</span>
                  ) : task.operatorId ? (
                    <ShortId value={task.operatorId} label="mã người điều khiển"/>
                  ) : (
                    <span className="pmSurveyDetailMuted">Chưa phân công</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Loại khảo sát</dt>
                <dd>{surveyTypeText(task.surveyType)}</dd>
              </div>
              {task.parentTaskId && (
                <div>
                  <dt>Nhiệm vụ gốc</dt>
                  <dd className="pmSurveyDetailMono">
                    {getTaskHref ? (
                      <a className="recordLink" href={getTaskHref(task.parentTaskId, projectId)}>
                        <ShortId value={task.parentTaskId} label="mã nhiệm vụ gốc" compact/>
                      </a>
                    ) : (
                      <ShortId value={task.parentTaskId} label="mã nhiệm vụ gốc"/>
                    )}
                  </dd>
                </div>
              )}
              {task.supplementTaskId && (
                <div>
                  <dt>Nhiệm vụ bổ sung</dt>
                  <dd className="pmSurveyDetailMono">
                    {getTaskHref ? (
                      <a className="recordLink" href={getTaskHref(task.supplementTaskId, projectId)}>
                        <ShortId value={task.supplementTaskId} label="mã nhiệm vụ bổ sung" compact/>
                      </a>
                    ) : (
                      <ShortId value={task.supplementTaskId} label="mã nhiệm vụ bổ sung"/>
                    )}
                  </dd>
                </div>
              )}
            </dl>
          </article>

          <SurveyTaskActions key={task.id} task={task} datasets={datasetsState} onUpdated={setUpdatedTask} getTaskHref={getTaskHref}/>

          <article className="pmSurveyDetailCard" data-scroll-anchor={`survey-task-scope-${task.id}`}>
            <header className="pmSurveyDetailCardHead">
              <h2>
                <MapPin size={18} aria-hidden="true"/>
                <span>Phạm vi hình học đã ghim</span>
              </h2>
              {workPackageState.data && (
                <span className="pmSurveyDetailMetaBadge">
                  {workPackageState.data.geometryRefs.length} tham chiếu tuyến
                </span>
              )}
            </header>

            {task.scope.length === 0 ? (
              <EmptyState title="Chưa ghi nhận phạm vi hình học trên nhiệm vụ này."/>
            ) : (
              <ul className="pmSurveyDetailScopeList">
                {task.scope.map((pin, idx) => (
                  <li key={`${pin.routeVersionId}-${pin.segmentSetId ?? 'all'}-${idx}`} className="pmSurveyDetailScopeItem">
                    <div className="pmSurveyDetailScopeRow">
                      <span>Phiên bản tuyến</span>
                      <ShortId value={pin.routeVersionId} label="mã phiên bản tuyến"/>
                    </div>
                    {pin.segmentSetId && (
                      <div className="pmSurveyDetailScopeRow">
                        <span>Bộ đoạn công bố</span>
                        <ShortId value={pin.segmentSetId} label="mã bộ đoạn"/>
                      </div>
                    )}
                    {Array.isArray(pin.segmentIds) && pin.segmentIds.length > 0 && (
                      <div className="pmSurveyDetailScopeRow">
                        <span>Số đoạn chọn</span>
                        <strong className="pmSurveyDetailMono">{pin.segmentIds.length}</strong>
                      </div>
                    )}
                    {pin.targetBand && (
                      <div className="pmSurveyDetailScopeRow">
                        <span>Dải khảo sát</span>
                        <span>{surveyBands.find(([band]) => band === pin.targetBand)?.[1] ?? 'Chưa xác định'}</span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <div className="pmSurveyDetailSubBlock">
              <h3>
                <Layers size={15} aria-hidden="true"/>
                <span>Gói công việc nhiệm vụ</span>
              </h3>
              <ResourceState state={workPackageState} loading="Đang tải gói công việc nhiệm vụ…"/>
              {workPackageState.data && <p>Phạm vi đã được ghi nhận trong gói công việc.</p>}
            </div>
          </article>

          <article className="pmSurveyDetailCard" data-scroll-anchor={`survey-task-datasets-${task.id}`}>
            <header className="pmSurveyDetailCardHead">
              <h2>
                <Film size={18} aria-hidden="true"/>
                <span>Các lượt nộp dữ liệu</span>
              </h2>
              {datasetsState.data && (
                <span className="pmSurveyDetailMetaBadge">{datasets.length} lượt nộp</span>
              )}
            </header>

            <ResourceState state={datasetsState} loading="Đang tải danh sách lượt nộp dữ liệu…"/>

            {datasetsState.data && datasets.length === 0 && (
              <EmptyState title="Chưa có lượt nộp dữ liệu cho nhiệm vụ này.">
                Dữ liệu chuyến bay sẽ hiển thị tại đây sau khi người điều khiển nộp video.
              </EmptyState>
            )}

            {datasetsState.data && datasets.length > 0 && (
              <ul className="pmSurveyDetailDatasetList">
                {datasets.map(dataset => {
                  const datasetHref = getDatasetHref?.(dataset.id, projectId);
                  return (
                    <li
                      key={dataset.id}
                      className="pmSurveyDetailDatasetItem"
                      data-scroll-anchor={`survey-dataset-${dataset.id}`}
                    >
                      <div className="pmSurveyDetailDatasetMeta">
                        <strong className="pmSurveyDetailMono">Lượt nộp {dataset.versionNo}</strong>
                        <StatusPill tone={statusTone(dataset.integrityStatus)}>
                          {normalizeStatusText(dataset.integrityStatus)}
                        </StatusPill>
                        <span className="pmSurveyDetailMono">
                          {dataset.submittedAt ? formatDateTime(dataset.submittedAt) : 'Chưa rõ thời điểm nộp'}
                        </span>
                        <ShortId
                          value={dataset.id}
                          label="mã lượt nộp"
                          disambiguate={datasetDupPrefixes}
                          compact
                        />
                      </div>
                      {datasetHref && (
                        <a className="secondary pmSurveyDetailLinkBtn" href={datasetHref}>
                          <span>Xem lượt nộp</span>
                          <ArrowRight size={14} aria-hidden="true"/>
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </article>
        </>
      )}
    </section>
  );
}

export function PmSurveyPlanDetail({
  projectId,
  planId,
  occurrenceId,
  projectName,
  backHref,
  getOccurrenceHref,
  getTaskHref,
}: PmSurveyPlanDetailProps) {
  const planState = useResource(
    projectId && planId ? `pm-survey-plan:${projectId}:${planId}` : '',
    signal => readSurveyPlan(projectId, planId, signal),
  );

  const [refreshed, setRefreshed] = useState<SurveyPlanDetail>();
  const plan = refreshed?.id === planId && refreshed.projectId === projectId ? refreshed : planState.data;
  const planProjectId = (plan as {projectId?: string} | undefined)?.projectId;
  const planWrongProject = Boolean(planProjectId && planProjectId.toLowerCase() !== projectId.toLowerCase());
  const occurrences = plan?.occurrences ?? [];
  const selectedOccurrence = occurrenceId
    ? occurrences.find(o => o.id === occurrenceId)
    : undefined;
  const occDupPrefixes = useMemo(() => duplicatedPrefixes(occurrences.map(o => o.id)), [occurrences]);
  const settled = Boolean(!projectId.trim() || !planId.trim() || planState.data !== undefined || planState.error);

  if (!projectId.trim() || !planId.trim()) {
    return (
      <section className="stack pmSurveyDetail" data-route-ready="true">
        <EmptyState title="Thiếu thông tin dự án hoặc kế hoạch khảo sát.">
          {backHref && (
            <a className="secondary pmSurveyDetailBack" href={backHref}>
              <ArrowLeft size={15} aria-hidden="true"/>
              <span>Quay lại danh sách khảo sát</span>
            </a>
          )}
        </EmptyState>
      </section>
    );
  }

  return (
    <section
      className="stack pmSurveyDetail"
      aria-label="Chi tiết kế hoạch khảo sát"
      data-route-ready={settled ? 'true' : 'false'}
    >
      <header className="pmSurveyDetailHeader">
        {backHref && (
          <a className="secondary pmSurveyDetailBack" href={backHref}>
            <ArrowLeft size={15} aria-hidden="true"/>
            <span>Quay lại danh sách</span>
          </a>
        )}
        <div className="pmSurveyDetailTitleBlock">
          <h1>
            <CalendarClock size={22} aria-hidden="true"/>
            <span>{plan ? surveyTypeText(plan.surveyType) : 'Chi tiết kế hoạch khảo sát'}</span>
          </h1>
          {projectName?.trim() && (
            <p className="pmSurveyDetailProjectName">{projectName.trim()}</p>
          )}
        </div>
      </header>

      <ResourceState state={planState} loading="Đang tải chi tiết kế hoạch khảo sát…"/>

      {plan && planWrongProject && (
        <EmptyState title="Kế hoạch khảo sát không thuộc dự án đang chọn.">
          {backHref && (
            <a className="secondary pmSurveyDetailBack" href={backHref}>
              <ArrowLeft size={15} aria-hidden="true"/>
              <span>Quay lại danh sách khảo sát</span>
            </a>
          )}
        </EmptyState>
      )}

      {plan && !planWrongProject && occurrenceId && !selectedOccurrence && (
        <EmptyState title="Lượt bay không tồn tại trong kế hoạch khảo sát này.">
          {backHref && (
            <a className="secondary pmSurveyDetailBack" href={backHref}>
              <ArrowLeft size={15} aria-hidden="true"/>
              <span>Quay lại danh sách khảo sát</span>
            </a>
          )}
        </EmptyState>
      )}

      {plan && !planWrongProject && (!occurrenceId || selectedOccurrence) && (
        <>
          <article className="pmSurveyDetailCard" data-scroll-anchor={`survey-plan-detail-${plan.id}`}>
            <header className="pmSurveyDetailCardHead">
              <h2>{selectedOccurrence ? 'Thông tin lượt bay' : 'Thông tin kế hoạch'}</h2>
              <StatusPill tone={statusTone(selectedOccurrence?.status ?? plan.status)}>
                {normalizeStatusText(selectedOccurrence?.status ?? plan.status)}
              </StatusPill>
            </header>

            <dl className="pmSurveyDetailFacts">
              <div>
                <dt>Mã kế hoạch</dt>
                <dd className="pmSurveyDetailMono">
                  <ShortId value={plan.id} label="mã kế hoạch"/>
                </dd>
              </div>
              {selectedOccurrence && (
                <div>
                  <dt>Mã lượt bay</dt>
                  <dd className="pmSurveyDetailMono">
                    <ShortId value={selectedOccurrence.id} label="mã lượt bay"/>
                  </dd>
                </div>
              )}
              <div>
                <dt>Thời gian bắt đầu dự kiến</dt>
                <dd className="pmSurveyDetailMono">
                  {formatDateTime(selectedOccurrence?.plannedStartAt ?? plan.plannedAt)}
                </dd>
              </div>
              {(selectedOccurrence?.plannedEndAt ?? plan.plannedEndAt) && (
                <div>
                  <dt>Thời gian kết thúc dự kiến</dt>
                  <dd className="pmSurveyDetailMono">
                    {formatDateTime((selectedOccurrence?.plannedEndAt ?? plan.plannedEndAt) as string)}
                  </dd>
                </div>
              )}
              <div>
                <dt>Trạng thái phạm vi</dt>
                <dd>{plan.scopeAvailability ? statusLabel(plan.scopeAvailability) : '—'}</dd>
              </div>
            </dl>
          </article>

          <SurveyPlanPostpone key={selectedOccurrence?.id ?? plan.id} plan={plan} occurrence={selectedOccurrence} onUpdated={setRefreshed}/>
          {!selectedOccurrence && <SurveyPlanComplete key={'complete-' + plan.id} projectId={projectId} plan={plan} onCompleted={setRefreshed}/>}
          <SurveyTaskAssign key={'assign-' + (selectedOccurrence?.id ?? plan.id)} projectId={projectId}
            from={{plan, occurrence: selectedOccurrence}}
            taskHref={getTaskHref ? id => getTaskHref(id, projectId) : undefined}
            refreshPlan={async () => setRefreshed(await readSurveyPlan(projectId, plan.id))}/>

          <article className="pmSurveyDetailCard" data-scroll-anchor={`survey-plan-occurrences-${plan.id}`}>
            <header className="pmSurveyDetailCardHead">
              <h2>Các lượt trong kế hoạch</h2>
              <span className="pmSurveyDetailMetaBadge">{occurrences.length} lượt</span>
            </header>

            {occurrences.length === 0 ? (
              <EmptyState title="Kế hoạch chưa có lượt bay định kỳ nào."/>
            ) : (
              <ul className="pmSurveyDetailDatasetList">
                {occurrences.map(occ => {
                  const occHref = getOccurrenceHref?.(occ.id, plan.id, projectId);
                  return (
                    <li
                      key={occ.id}
                      className={
                        'pmSurveyDetailDatasetItem' + (occ.id === occurrenceId ? ' isCurrent' : '')
                      }
                      data-scroll-anchor={`survey-occurrence-${occ.id}`}
                    >
                      <div className="pmSurveyDetailDatasetMeta">
                        <strong className="pmSurveyDetailMono">{formatDateTime(occ.plannedStartAt)}</strong>
                        {occ.plannedEndAt && (
                          <span className="pmSurveyDetailMono">→ {formatDateTime(occ.plannedEndAt)}</span>
                        )}
                        <StatusPill tone={statusTone(occ.status)}>
                          {normalizeStatusText(occ.status)}
                        </StatusPill>
                        <ShortId
                          value={occ.id}
                          label="mã lượt bay"
                          disambiguate={occDupPrefixes}
                          compact
                        />
                      </div>
                      {occHref && (
                        <a
                          className="secondary pmSurveyDetailLinkBtn"
                          href={occHref}
                          aria-current={occ.id === occurrenceId ? 'page' : undefined}
                        >
                          <span>Xem lượt</span>
                          <ArrowRight size={14} aria-hidden="true"/>
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </article>
        </>
      )}
    </section>
  );
}

export default PmSurveyTaskDetail;
