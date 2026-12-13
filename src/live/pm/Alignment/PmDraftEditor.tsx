import {useResource} from '../../core/resource';
import {EmptyState, LoadingState} from '../../shared/ResourceState/ResourceState';
import {readGeometryDraft, readGeometrySubmission} from '../AlignmentWorkflow/AlignmentWorkflow.api';
import {isAllowedEngineeringSrid} from '../AlignmentWorkflow/AlignmentWorkflow.geojson';
import {DraftSourceForm} from '../AlignmentWorkflow/DraftSourceForm';

export function PmDraftEditor({projectId, draftId, engineeringSrid, canPreview, onSaved}: {
  projectId: string;
  draftId: string | null;
  engineeringSrid?: number;
  canPreview: boolean;
  onSaved: (id: string) => void;
}) {
  const {data, error, retry} = useResource(`${projectId}/${draftId ?? ''}`, async signal => {
    const submission = await readGeometrySubmission(projectId, signal);
    if (submission.status !== 'ok' && submission.status !== 'empty') throw new Error(submission.message);

    const storedDraftId = submission.status === 'ok' ? submission.submission.draftId : draftId;
    if (submission.status === 'ok' && (!storedDraftId || (draftId && draftId !== storedDraftId))) {
      throw new Error('Bản nháp đã chọn không khớp với bản trình của dự án.');
    }
    const submissionStatus = submission.status === 'ok' ? submission.submission.status : null;
    if (!storedDraftId) return {draft: null, readiness: null, submissionStatus};

    const detail = await readGeometryDraft(projectId, storedDraftId, signal);
    if (detail.status === 'empty') throw new Error('Bản nháp đã chọn không còn khả dụng.');
    if (detail.status === 'readiness_error') {
      return {draft: detail.draft, readiness: null, readinessError: detail.message, submissionStatus};
    }
    if (detail.status !== 'ok') throw new Error(detail.message);
    return {draft: detail.draft, readiness: detail.readiness, submissionStatus};
  });

  if (error) return <EmptyState title="Chưa thể mở bản nháp tim tuyến">
    <p>{error}</p>
    <button type="button" className="secondary" onClick={retry}>Thử lại</button>
  </EmptyState>;
  if (!data) return <LoadingState label="Đang tải hồ sơ bản nháp…"/>;

  const srid = isAllowedEngineeringSrid(engineeringSrid) ? engineeringSrid : null;

  return <DraftSourceForm projectId={projectId} draftPresence={data.draft ? 'editable' : 'absent'}
    draft={data.draft} readiness={data.readiness} readinessError={data.readinessError}
    confirmedEngineeringSrid={srid} canEdit={true}
    submissionStatus={data.submissionStatus} canPreview={canPreview}
    onDraftSaved={draft => {
      if (draft.id === draftId) retry();
      else onSaved(draft.id);
    }} onRefresh={retry}/>;
}
