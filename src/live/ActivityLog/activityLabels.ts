import {statusLabel} from '../core/labels';

export const actionLabels: Record<string, string> = {
  survey_task_created: 'Tạo nhiệm vụ khảo sát',
  survey_task_accept: 'Nhận nhiệm vụ khảo sát',
  survey_dataset_submitted: 'Nộp dữ liệu khảo sát',
  survey_task_supplement: 'Bổ sung dữ liệu khảo sát',
  'AI_ATTEMPT.Ingested': 'Ghi kết quả phân tích AI',
  'AI_ATTEMPT.Running': 'Đang chạy phân tích AI',
  'AI_ATTEMPT.ArtifactsReady': 'Đã tạo kết quả ảnh AI',
  'AI_ATTEMPT.RetryableFailed': 'Phân tích AI lỗi (có thể thử lại)',
  'AI_ATTEMPT.TerminalFailed': 'Phân tích AI thất bại',
  'PROCESSING_JOB.CREATED': 'Khởi tạo tiến trình AI',
  'PROCESSING_JOB.SUCCEEDED': 'Hoàn tất tiến trình AI',
  'PROCESSING_JOB.FAILED': 'Tiến trình AI thất bại',
  'REPAIR.PROPOSED': 'Lập phương án sửa chữa',
  'REPAIR.APPROVED': 'Duyệt phương án sửa chữa',
  'REPAIR.ASSIGNED': 'Giao đội sửa chữa',
  'REPAIR.CANCELLED': 'Hủy hạng mục sửa chữa',
  repair_assessment: 'Đánh giá hạng mục sửa chữa',
  'REPAIR.PM_REVIEWED': 'PM xem báo cáo sửa chữa',
  'REPAIR.SUBMITTED': 'Nộp báo cáo sửa chữa',
  repair_attempt_intake: 'Tiếp nhận minh chứng sửa chữa',
  repair_attempt_reviewed: 'Xem xét minh chứng sửa chữa',
  repair_final_confirmed: 'Xác nhận hoàn tất sửa chữa',
  repair_execution_start: 'Bắt đầu sửa chữa',
  repair_execution_finish: 'Hoàn thành thi công sửa chữa',
  'FIELD.ASSIGNED': 'Giao nhiệm vụ hiện trường',
  'FIELD.ACCEPTED': 'Nhận nhiệm vụ hiện trường',
  'FIELD.STARTED': 'Bắt đầu hiện trường',
  'FIELD.SUBMITTED': 'Nộp kết quả hiện trường',
  'FIELD.REVIEWED': 'Xem xét kết quả hiện trường',
  'FIELD.SUPPLEMENT': 'Bổ sung kết quả hiện trường',
  'FIELD.CANCELLED': 'Hủy nhiệm vụ hiện trường',
  case_created: 'Tiếp nhận hồ sơ phản ánh',
  case_triaged: 'Phân công hồ sơ phản ánh',
  case_assigned: 'Gán dự án cho phản ánh',
  case_concluded: 'Kết luận hồ sơ phản ánh',
  geometry_draft_submitted: 'Trình duyệt bản nháp tuyến',
  geometry_confirmed: 'Xác nhận tim tuyến',
  geometry_rejected: 'Từ chối bản nháp tuyến',
};

export function translateAction(action: string, sourceType?: string): string {
  if (actionLabels[action]) return actionLabels[action];
  const lower = action.toLowerCase();
  if (lower.includes('ingest') || lower.includes('outcome') || sourceType === 'AiVideoAttemptOutcome') return 'Cập nhật kết quả phân tích AI';
  if (lower.includes('processing') || sourceType === 'ProcessingJob') return 'Cập nhật tiến trình xử lý AI';
  if (lower.includes('dataset')) return 'Cập nhật bộ dữ liệu khảo sát';
  if (lower.includes('survey')) return 'Cập nhật nhiệm vụ khảo sát';
  if (lower.includes('geometry')) return 'Cập nhật bản nháp tuyến';
  if (lower.includes('case')) return 'Cập nhật hồ sơ phản ánh';
  if (lower.includes('repair')) return 'Cập nhật hạng mục sửa chữa';
  const mapped = statusLabel(action);
  return mapped && mapped !== 'Chưa xác định' && mapped !== action ? mapped : 'Cập nhật nghiệp vụ hệ thống';
}
