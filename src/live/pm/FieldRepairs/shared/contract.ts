import {ApiError} from '../../../core/http';

/**
 * Shared route-integration props passed by the Codex-owned PM shell.
 */
export type PmFieldRepairsViewProps = {
  projectId: string;
  queryString: string;
  navigate: (to: string, replace?: boolean) => void;
};

/**
 * Explicit task scope separation:
 * - MEASURE_ONLY belongs exclusively to Field Inspections.
 * - REPAIR_EXECUTION belongs exclusively to Repair-owned task flows.
 */
export type TaskScope = 'MEASURE_ONLY' | 'REPAIR_EXECUTION';

export type RepairMode = 'Normal' | 'FastTrack';

export const REPAIR_BINDING_NOT_CURRENT_MESSAGE =
  'Liên kết sửa chữa hiện không còn hiệu lực. Hãy kiểm tra lại trạng thái hồ sơ nguồn trước khi thực hiện bước tiếp theo.';

const GENERIC_API_ERROR_MESSAGE =
  'Máy chủ chưa xử lý được yêu cầu. Vui lòng thử lại.';

export function isBindingNotCurrentError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && error.code === 'repair_binding_not_current';
}

/**
 * Returns a sanitized Vietnamese message. Never exposes raw Error.message from unknown errors.
 */
export function toUserErrorMessage(error: unknown): string {
  if (isBindingNotCurrentError(error)) {
    return REPAIR_BINDING_NOT_CURRENT_MESSAGE;
  }
  if (error instanceof ApiError) {
    return error.message;
  }
  return GENERIC_API_ERROR_MESSAGE;
}
