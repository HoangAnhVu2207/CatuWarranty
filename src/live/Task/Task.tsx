import {useMemo, useRef, useState} from 'react';
import {ArrowRight, Film, Plane} from 'lucide-react';
import {request, pages} from '../core/http';
import {useResource} from '../core/resource';
import {EmptyState, ResourceState} from '../shared/ResourceState/ResourceState';
import {DeadlinePill, ShortId, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {MediaPreviewCard} from '../shared/MediaPreviewCard/MediaPreviewCard';
import {RecordPreview} from '../shared/RecordPreview/RecordPreview';
import {SearchInput} from '../shared/SearchInput/SearchInput';
import {framePreviewSrc, loadProjectSurfaceFrames} from '../shared/RouteMap/surface-frames.api';
import {duplicatedPrefixes, formatDateTime, statusLabel} from '../core/labels';
import {useCardEntrance} from '../core/motion';
import {projectRoot, surveys, taskLabel, type Task, type Plan, type Dataset} from '../core/schedule';
import {workspaceHref} from '../core/navigation';
import './Task.scss';

const isCompleted = (status?: string) => ['COMPLETED', 'APPROVED', 'CONFIRMED', 'CANCELLED'].includes((status ?? '').toUpperCase());
const isSupplement = (status?: string) => ['NEEDS_SUPPLEMENT', 'SUPPLEMENT_REQUIRED', 'PENDING_SUPPLEMENT', 'CHANGES_REQUESTED', 'REJECTED'].includes((status ?? '').toUpperCase());

function isNearOrOverdue(task: Task): boolean {
  if (!task.dueAt || isCompleted(task.status)) return false;
  const ms = Date.parse(task.dueAt);
  if (!Number.isFinite(ms)) return false;
  return ms <= Date.now() + 72 * 3600_000;
}

function taskPriorityTier(task: Task): number {
  if (isSupplement(task.status)) return 0;
  if (isNearOrOverdue(task)) return 1;
  if (task.dueAt && !isCompleted(task.status)) return 2;
  return 3;
}

export function SurveyIndex({project}: {project: string}) {
  const state = useResource(project, signal => surveys(project, signal));
  const framesState = useResource('surface-gallery/' + project, () => loadProjectSurfaceFrames(project));
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'priority' | 'supplement' | 'due'>('all');
  const scope = useRef<HTMLDivElement>(null);
  const allTasks = state.data ?? [];
  const dupIds = useMemo(() => duplicatedPrefixes(allTasks.map(t => t.id)), [allTasks]);
  const frames = framesState.data?.frames ?? [];

  const sortedTasks = useMemo(() => {
    return [...allTasks].sort((a, b) => {
      const ta = taskPriorityTier(a);
      const tb = taskPriorityTier(b);
      if (ta !== tb) return ta - tb;
      const da = a.dueAt ? Date.parse(a.dueAt) : Number.POSITIVE_INFINITY;
      const db = b.dueAt ? Date.parse(b.dueAt) : Number.POSITIVE_INFINITY;
      if (da !== db) return da - db;
      return a.id.localeCompare(b.id);
    });
  }, [allTasks]);

  const supplementCount = useMemo(() => allTasks.filter(t => isSupplement(t.status)).length, [allTasks]);
  const nearDueCount = useMemo(() => allTasks.filter(isNearOrOverdue).length, [allTasks]);
  const priorityCount = useMemo(() => allTasks.filter(t => isSupplement(t.status) || isNearOrOverdue(t)).length, [allTasks]);

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortedTasks.filter(task => {
      if (filter === 'supplement' && !isSupplement(task.status)) return false;
      if (filter === 'due' && !isNearOrOverdue(task)) return false;
      if (filter === 'priority' && !(isSupplement(task.status) || isNearOrOverdue(task))) return false;
      if (!q) return true;
      return `${taskLabel(task)} ${statusLabel(task.status)} ${task.operatorDisplayName ?? ''} ${task.id}`.toLowerCase().includes(q);
    });
  }, [sortedTasks, filter, query]);

  useCardEntrance(scope, state.data);
  return <section className="stack supTasks">
    <header className="supFeatureTitle">
      <h1>Nhiệm vụ khảo sát</h1>
      {state.data && <p>{state.data.length} nhiệm vụ · ưu tiên Chờ bổ sung và gần đến hạn</p>}
    </header>
    {Boolean(state.data?.length) && (
      <div className="supTaskToolbar">
        <div className="supTaskFilters" role="group" aria-label="Lọc nhiệm vụ khảo sát">
          <button type="button" className="secondary" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
            Tất cả ({allTasks.length})
          </button>
          <button type="button" className="secondary" aria-pressed={filter === 'priority'} onClick={() => setFilter('priority')}>
            Cần ưu tiên ({priorityCount})
          </button>
          <button type="button" className="secondary" aria-pressed={filter === 'supplement'} onClick={() => setFilter('supplement')}>
            Chờ bổ sung ({supplementCount})
          </button>
          <button type="button" className="secondary" aria-pressed={filter === 'due'} onClick={() => setFilter('due')}>
            Gần / quá hạn ({nearDueCount})
          </button>
        </div>
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Tìm theo tên nhiệm vụ, người bay, mã…"
          ariaLabel="Tìm nhiệm vụ khảo sát"
        />
      </div>
    )}
    <ResourceState state={state} loading="Đang tải nhiệm vụ khảo sát…"/>
    {state.data?.length === 0 && <EmptyState title="Chưa có nhiệm vụ khảo sát.">
      Nhiệm vụ sẽ xuất hiện khi quản lý dự án phân công chuyến bay.
    </EmptyState>}
    {state.data && state.data.length > 0 && filteredTasks.length === 0 && (
      <EmptyState title="Không có nhiệm vụ khớp bộ lọc hiện tại.">
        <button type="button" className="secondary" onClick={() => { setFilter('all'); setQuery(''); }}>
          Xem tất cả nhiệm vụ
        </button>
      </EmptyState>
    )}
    <div className="rgMediaGrid" ref={scope}>
      {filteredTasks.map(task => {
        const previewFrame = frames.find(frame => frame.taskId === task.id);
        const href = workspaceHref(project, 'surveys/' + task.id);
        const tone = isSupplement(task.status) ? 'issue' : isCompleted(task.status) ? 'ok' : task.status === 'SUBMITTED' ? 'wait' : 'neutral';
        return <MediaPreviewCard
          key={task.id}
          kind="survey"
          imageSrc={framePreviewSrc(previewFrame)}
          pending={!framesState.data && !framesState.error}
          imageAlt={taskLabel(task)}
          topRight={<span className="rgMediaGlassPill">Khảo sát drone</span>}
          title={<><Plane size={16} aria-hidden="true"/>{taskLabel(task)}</>}
          subtitle={`Người điều khiển: ${task.operatorDisplayName ?? 'Chưa phân công'}`}
          meta={<div className="supTaskOrderedMeta">
            <StatusPill tone={tone}>{statusLabel(task.status)}</StatusPill>
            {task.dueAt
              ? <DeadlinePill at={task.dueAt} status={task.status} prefix="Hạn nộp"/>
              : <span className="supTaskNoDue">Chưa có hạn nộp</span>}
            <span className="supTaskCodeChip">Mã <ShortId value={task.id} label="mã nhiệm vụ" disambiguate={dupIds} compact/></span>
          </div>}
          actions={<a className="secondary supTaskLink" href={href}>Mở nhiệm vụ <ArrowRight size={15} aria-hidden="true"/></a>}
        />;
      })}
    </div>
  </section>;
}

export default function Detail({project,kind,id,occurrenceId}: {project:string;kind:string;id:string;occurrenceId?:string}) {
  const field = kind === 'field';
  const plan = kind === 'plan';
  const path = plan ? '/survey-plans/'+id : field ? projectRoot(project)+'/field-inspection-tasks/'+id : '/survey-tasks/'+id;
  const detail = useResource(path+project, async signal => {
    const row = await request<Task & Plan>(path,{signal});
    if (row.projectId !== project) throw Error('Hồ sơ thuộc dự án khác.');
    return row;
  });
  const operators = useResource(!field && !plan ? project : '', signal => field || plan ? Promise.resolve([]) : surveys(project,signal));
  const data = detail.data;
  const occurrence = plan && occurrenceId ? data?.occurrences?.find(row=>row.id===occurrenceId) : undefined;
  const operator = data?.operatorDisplayName || operators.data?.find(task => task.id === id)?.operatorDisplayName;
  const recordLabel = plan ? 'Mã kế hoạch' : 'Mã nhiệm vụ';
  const dueOrStart = occurrence?.plannedStartAt ?? (plan ? data?.plannedAt : data?.dueAt);
  const currentStatus = occurrence?.status ?? data?.status;
  return <section className="stack supTasks">
    <header className="supFeatureTitle">
      <h1>{plan ? 'Kế hoạch bay' : field ? 'Nhiệm vụ hiện trường' : data ? taskLabel(data) : 'Nhiệm vụ khảo sát'}</h1>
    </header>
    <ResourceState state={detail} loading="Đang tải hồ sơ…"/>
    {data && plan && occurrenceId && !occurrence && <EmptyState title="Lượt bay không còn trong kế hoạch này.">
      <a className="recordLink" href={workspaceHref(project,'plan/'+id)}>Mở kế hoạch bay</a>
    </EmptyState>}
    {data && (!plan || !occurrenceId || occurrence) && <>
      <article className={'panel supTaskCard' + (field ? ' supFieldTaskCard' : '')}>
        <header>
          <h2>Thông tin {occurrence ? 'lượt bay' : plan ? 'kế hoạch' : 'nhiệm vụ'}</h2>
          <StatusPill tone={isCompleted(currentStatus) ? 'ok' : currentStatus === 'SUBMITTED' ? 'wait' : 'neutral'}>
            {statusLabel(currentStatus)}
          </StatusPill>
        </header>
        {field && <FieldPreview taskPath={path} task={id} submission={data.latestSubmissionId}/>}
        <div className="supTaskHighlight" data-testid="task-due-once">
          {dueOrStart
            ? <DeadlinePill at={dueOrStart} prefix={plan ? 'Giờ bay dự kiến' : 'Hạn nộp'} status={currentStatus}/>
            : <span className="supTaskNoDue">{plan ? 'Chưa có giờ bay dự kiến' : 'Chưa có hạn nộp'}</span>}
          <span className="supTaskCodeChip">{recordLabel} #{id.slice(0, 4)}</span>
        </div>
        <dl className="supTaskFacts">
          <div><dt>{recordLabel}</dt><dd><ShortId value={id} label={recordLabel.toLowerCase()}/></dd></div>
          {occurrence && <div><dt>Mã lượt bay</dt><dd><ShortId value={occurrence.id} label="mã lượt bay"/></dd></div>}
          {occurrence?.plannedEndAt && <div><dt>Giờ kết thúc dự kiến</dt><dd>{formatDateTime(occurrence.plannedEndAt)}</dd></div>}
          {!field && !plan && <div><dt>Người điều khiển</dt><dd>{operator ?? (operators.data === undefined && !operators.error ? 'Đang tải…' : data.operatorId
            ? <ShortId value={data.operatorId} label="mã nhân sự"/> : 'Chưa phân công')}</dd></div>}
          {field && data.taskCode && <div><dt>Mã hiện trường</dt><dd><ShortId value={data.taskCode} label="mã hiện trường"/></dd></div>}
        </dl>
        {!dueOrStart && !operator && !field && !plan && (
          <p className="supTaskNoData">Hồ sơ hiện chưa đủ dữ liệu phân công hoặc hạn nộp từ kế hoạch khảo sát.</p>
        )}
        {data.instructions && <p className="supTaskInstructions">{data.instructions}</p>}
      </article>
      {plan && data.occurrences?.length ? <section className="panel supTaskCard">
        <h2>Các lượt trong kế hoạch</h2>
        <ul className="supTaskOccurrences">{data.occurrences.map(row => <li key={row.id}>
          <a className="recordLink" aria-current={row.id===occurrenceId?'page':undefined}
            href={workspaceHref(project,'plan/'+id+'/'+row.id)}>{formatDateTime(row.plannedStartAt)}</a>
          <StatusPill>{statusLabel(row.status)}</StatusPill>
        </li>)}</ul>
      </section> : null}
      {!field && !plan && <Datasets project={project} task={id}/>}
    </>}
  </section>;
}

function Datasets({project,task}: {project:string;task:string}) {
  const state = useResource(task,signal => pages<Dataset>('/survey-tasks/'+task+'/datasets',signal));
  const frames = useResource('surface-gallery/' + project, () => loadProjectSurfaceFrames(project));
  return <section className="stack supTaskDatasets">
    <h2>Các lượt nộp video</h2>
    <ResourceState state={state} loading="Đang tải lượt nộp video…"/>
    {state.data?.length === 0 && <EmptyState title="Chưa có lượt nộp video.">
      Video sẽ xuất hiện sau khi người điều khiển nộp dữ liệu chuyến bay.
    </EmptyState>}
    {state.data?.map(dataset => <article className="panel supTaskCard" key={dataset.id}>
      <header><h3><Film size={18} aria-hidden="true"/>Lượt nộp {dataset.versionNo}</h3>
        <StatusPill>{statusLabel(dataset.integrityStatus)}</StatusPill></header>
      <RecordPreview kind="video" compact alt="Khung hình của lượt nộp video" pending={!frames.data && !frames.error}
        src={framePreviewSrc(frames.data?.frames.find(frame => frame.taskId === task && frame.datasetId === dataset.id))}/>
      <dl className="supTaskFacts">
        <div><dt>Thời điểm nộp</dt><dd>{formatDateTime(dataset.submittedAt)}</dd></div>
        <div><dt>Mã lượt nộp</dt><dd><ShortId value={dataset.id} label="mã lượt nộp"/></dd></div>
      </dl>
      <a data-testid="dataset" className="primary supTaskLink" href={workspaceHref(project,'dataset/'+dataset.id)}>
        Xem video &amp; phân tích AI <ArrowRight size={16} aria-hidden="true"/><span className="supSrOnly"> →</span>
      </a>
    </article>)}
  </section>;
}

function FieldPreview({taskPath, task, submission}: {taskPath: string; task: string; submission?: string}) {
  const evidence = useResource(taskPath + '/submissions/' + (submission ?? ''), async signal => {
    if (!submission) return null;
    const row = await request<{id: string; taskId: string; evidence?: {fileId?: string; purpose: string}[]}>(
      taskPath + '/submissions/' + encodeURIComponent(submission), {signal});
    if (row.id !== submission || row.taskId !== task) return null;
    const entries = row.evidence?.filter(item => item.fileId) ?? [];
    const file = entries.find(item => item.purpose.toUpperCase() === 'AFTER') ?? entries[0];
    if (!file?.fileId) return null;
    const filePath = taskPath + '/evidence/' + encodeURIComponent(file.fileId);
    const metadata = await request<{state: string; mediaType: string}>(filePath, {signal});
    return metadata.state === 'VERIFIED' && metadata.mediaType.startsWith('image/') ? '/api/v1' + filePath + '/content' : null;
  });
  return <RecordPreview kind="field" compact src={evidence.data ?? undefined} alt="Ảnh minh chứng của nhiệm vụ hiện trường"
    fallbackLabel={evidence.error ? 'Chưa tải được ảnh hiện trường' : undefined}
    pending={Boolean(submission) && evidence.data === undefined && !evidence.error}/>;
}
