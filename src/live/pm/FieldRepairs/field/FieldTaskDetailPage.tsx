import {Suspense, lazy, useEffect, useMemo, useState} from 'react';
import {ArrowLeft} from 'lucide-react';
import {useResource} from '../../../core/resource';
import {PageHeader} from '../../../shared/PageHeader/PageHeader';
import {DeadlinePill, ShortId, StatusPill} from '../../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../../shared/ResourceState/ResourceState';
import {validLine, type Line} from '../../../Geometry/geometry.api';
import {FieldTaskActions} from './FieldTaskActions';
import {FieldTaskCode} from './FieldTaskCode';
import {ObservationGrants} from './ObservationGrants';
import {readFieldStartOrigin, readFieldTaskDetail, readFieldTaskGeometry} from './field.api';
import type {FieldTaskDetail} from './field.types';
import {
  fieldModeLabel,
  fieldPurposeLabel,
  fieldStatusLabel,
  fieldStatusTone,
  formatTaskCodeDisplay,
} from './field.labels';
import './FieldTaskDetailPage.scss';

const RouteMap = lazy(() => import('../../../shared/RouteMap/RouteMap'));

export interface FieldTaskDetailPageProps {
  projectId: string;
  taskId: string;
  projectName?: string;
  backHref: string;
}

function formatTime(value?: string | null): string {
  if (!value) return 'Chưa có';
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return 'Chưa có';
  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Ho_Chi_Minh',
  }).formatToParts(new Date(ms));
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

const SUB_ERRORS = {
  403: {title: 'Không có quyền xem mục này', description: 'Mục này nằm ngoài quyền xem hiện tại của bạn.'},
  404: {title: 'Chưa có dữ liệu cho mục này', description: 'Máy chủ chưa ghi nhận dữ liệu cho mục này.'},
};

export function FieldTaskDetailPage({projectId, taskId, projectName, backHref}: FieldTaskDetailPageProps) {
  const taskState = useResource(`pm-field-task:${projectId}:${taskId}`, signal =>
    readFieldTaskDetail(projectId, taskId, signal));
  const [retained, setRetained] = useState<FieldTaskDetail | undefined>(undefined);
  useEffect(() => {
    if (taskState.data && taskState.data.id === taskId) setRetained(taskState.data);
  }, [taskState.data, taskId]);
  const task = taskState.data ?? (taskState.error ? undefined : retained?.id === taskId ? retained : undefined);
  const taskOk = Boolean(task);

  const geometryState = useResource(
    taskOk ? `pm-field-geometry:${projectId}:${taskId}` : `pm-field-geometry-wait:${projectId}:${taskId}`,
    async signal => (taskOk ? readFieldTaskGeometry(projectId, taskId, signal) : undefined),
  );

  const originId = task?.firstStartOriginId?.trim() || '';
  const originState = useResource(
    taskOk && originId ? `pm-field-origin:${projectId}:${taskId}:${originId}` : `pm-field-origin-wait:${projectId}:${taskId}`,
    async signal => (taskOk && originId ? readFieldStartOrigin(projectId, taskId, signal) : undefined),
  );

  const line = useMemo<Line | undefined>(() => {
    const shape = geometryState.data?.route?.wgs84Geometry as Line | undefined;
    return validLine(shape) ? shape : undefined;
  }, [geometryState.data]);

  const backLink = (
    <a className="secondary fieldDetailBack" href={backHref}>
      <ArrowLeft size={15} aria-hidden="true"/>
      <span>Quay lại danh sách hiện trường</span>
    </a>
  );

  if (!task) {
    return (
      <section className="stack fieldDetail" data-route-ready={String(Boolean(taskState.error))}>
        <ResourceState
          state={taskState}
          loading="Đang tải nhiệm vụ hiện trường…"
          backHref={backHref}
          backLabel="Quay lại danh sách hiện trường"
          messages={{
            403: {title: 'Không xem được nhiệm vụ này', description: 'Nhiệm vụ không khả dụng với tài khoản hoặc dự án hiện tại.'},
            404: {title: 'Không xem được nhiệm vụ này', description: 'Nhiệm vụ không khả dụng với tài khoản hoặc dự án hiện tại.'},
          }}
        />
      </section>
    );
  }

  const code = task.taskCode?.trim() ?? '';
  const modeText = fieldModeLabel(task.mode);
  const settled = (geometryState.data !== undefined || Boolean(geometryState.error))
    && (!originId || originState.data !== undefined || Boolean(originState.error));
  const prov = originState.data?.timeProvenance?.trim();

  return (
    <section className="stack fieldDetail" aria-label="Chi tiết nhiệm vụ hiện trường" data-route-ready={String(settled)}>
      {backLink}
      <PageHeader
        title={code ? `Nhiệm vụ ${formatTaskCodeDisplay(code)}` : fieldPurposeLabel(task.purpose)}
        subtitle={projectName?.trim() || undefined}
        actions={
          <div className="fieldDetailBadges">
            <StatusPill tone={fieldStatusTone(task.status)}>{fieldStatusLabel(task.status)}</StatusPill>
            {task.dueAt ? <DeadlinePill at={task.dueAt} status={task.status}/> : <span className="fieldDetailMuted">Chưa đặt hạn</span>}
          </div>
        }
      />

      <div className="fieldDetailGrid">
        <section className="fieldDetailCard" aria-label="Thông tin nhiệm vụ">
          <h2>Thông tin nhiệm vụ</h2>
          <dl className="fieldDetailFacts">
            <div><dt>Mã nhiệm vụ</dt><dd>{code ? <FieldTaskCode code={code}/> : <ShortId value={task.id} label="mã nhiệm vụ" compact/>}</dd></div>
            <div><dt>Mục đích</dt><dd>{fieldPurposeLabel(task.purpose)}</dd></div>
            {modeText && <div><dt>Chế độ</dt><dd>{modeText}</dd></div>}
            <div><dt>Hạn nộp</dt><dd>{formatTime(task.dueAt)}</dd></div>
            <div><dt>Phân công</dt><dd>{task.assignmentId ? 'Đã có phân công' : 'Chưa phân công'}</dd></div>
            <div><dt>Lượt nộp</dt><dd>{task.latestSubmissionId ? 'Đã có lượt nộp' : 'Chưa nộp'}</dd></div>
          </dl>
          <h3>Hướng dẫn</h3>
          <p className="fieldDetailText">{task.instructions?.trim() || 'Không có hướng dẫn kèm theo.'}</p>
        </section>

        <section className="fieldDetailCard" aria-label="Điểm xuất phát">
          <h2>Điểm xuất phát</h2>
          {!originId ? (
            <p className="fieldDetailMuted">Chưa ghi nhận điểm xuất phát.</p>
          ) : originState.error || originState.data === undefined ? (
            <ResourceState state={originState} loading="Đang tải điểm xuất phát…" messages={SUB_ERRORS}/>
          ) : (
            <dl className="fieldDetailFacts">
              <div><dt>Thiết bị tự khai báo lúc</dt><dd>{formatTime(originState.data.claimedAt)}</dd></div>
              <div><dt>Máy chủ nhận lúc</dt><dd>{formatTime(originState.data.serverReceivedAt)}</dd></div>
              <div><dt>Xác minh bản gốc lúc</dt><dd>{formatTime(originState.data.verifiedOriginalAt)}</dd></div>
              <div><dt>Nguồn thời gian</dt><dd>{prov ? 'Có ghi nhận nguồn thời gian' : 'Chưa xác định'}</dd></div>
            </dl>
          )}
        </section>
      </div>

      <FieldTaskActions projectId={projectId} task={task} onUpdated={taskState.retry}/>

      <ObservationGrants project={projectId} task={task}/>

      <section className="fieldDetailCard fieldDetailMapCard" aria-label="Hình học tuyến">
        <h2>Hình học tuyến</h2>
        {geometryState.error || geometryState.data === undefined ? (
          <ResourceState state={geometryState} loading="Đang tải hình học…" messages={SUB_ERRORS}/>
        ) : line ? (
          <div className="fieldDetailMap">
            <Suspense fallback={<p className="fieldDetailMuted">Đang tải bản đồ…</p>}>
              <RouteMap line={line}/>
            </Suspense>
          </div>
        ) : (
          <EmptyState title="Chưa có tọa độ WGS84 hợp lệ để hiển thị tuyến."/>
        )}
      </section>
    </section>
  );
}
