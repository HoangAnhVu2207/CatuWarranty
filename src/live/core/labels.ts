const statuses: Record<string, string> = {
  UNKNOWN: 'Chưa xác định', UNAVAILABLE: 'Chưa có dữ liệu', NOT_APPLICABLE: 'Không áp dụng',
  AVAILABLE: 'Có dữ liệu', BLOCKED: 'Chưa đủ điều kiện', NOT_STARTED: 'Chưa bắt đầu',
  CONSTRUCTIONCOMPLETION: 'Hoàn thành thi công', OPERATIONALCLOSURE: 'Đóng vận hành',
  DECLARECONSTRUCTION: 'Trình hồ sơ hoàn thành thi công', CONFIRMCONSTRUCTION: 'Xác nhận hoàn thành thi công',
  CLOSEDEFECT: 'Đã đóng khiếm khuyết', OPERATIONALCLOSE: 'Đã ghi nhận đóng vận hành',
  ISSUETRANSFER: 'Đề nghị chuyển nghĩa vụ', ACCEPTTRANSFER: 'Đã tiếp nhận nghĩa vụ',
  RENEWEDHANDLINGSCOPE: 'Phạm vi xử lý bổ sung', BASIS_INVALIDATED: 'Cần đối chiếu lại căn cứ',
  PLANNED: 'Dự kiến', SUSPENDED: 'Đang tạm dừng',
  VERIFY: 'Đã xác minh', REVOKED: 'Đã thu hồi', COMMITTED: 'Đã ghi nhận',
  ACTIVE: 'Đang hoạt động', INACTIVE: 'Ngừng hoạt động', RETIRED: 'Ngừng sử dụng', MAINTENANCE: 'Đang bảo trì',
  ENABLED: 'Đang hoạt động', DISABLED: 'Đã vô hiệu hóa', LOCKED: 'Đã khóa', INVITED: 'Đã gửi lời mời',
  OPEN: 'Đang theo dõi', CLOSED: 'Đã đóng', DRAFT: 'Bản nháp', ASSIGNED: 'Đã giao', NEW_ASSIGNED: 'Đã giao', ACCEPTED: 'Đã tiếp nhận',
  PENDING: 'Đang chờ', READY: 'Sẵn sàng', SCHEDULED: 'Đã lên lịch', OVERDUE: 'Quá hạn',
  SUBMITTED: 'Đã nộp', IN_PROGRESS: 'Đang thực hiện', COMPLETED: 'Đã hoàn tất', CONFIRMED: 'Đã xác nhận',
  CANCELED: 'Đã hủy', CANCELLED: 'Đã hủy', DECLINED: 'Đã từ chối', REASSIGNED: 'Đã luân chuyển',
  REJECTED: 'Đã từ chối', NEEDS_SUPPLEMENT: 'Chờ bổ sung', SUPPLEMENT_REQUIRED: 'Chờ bổ sung',
  PENDING_SUPPLEMENT: 'Chờ bổ sung', NEEDS_REVISION: 'Cần chỉnh sửa',
  PASSED: 'Đạt chuẩn', VERIFIED: 'Đã xác minh', FAILED: 'Xử lý thất bại', SUCCEEDED: 'Đã hoàn tất',
  INGESTED: 'Đã phân tích', RUNNING: 'Đang phân tích', QUEUED: 'Đang xếp hàng',
  PROCESSING: 'Đang phân tích', EXPIRED: 'Đã hết hạn', ELIGIBLE: 'Đủ điều kiện',
  NOT_ELIGIBLE: 'Chưa đủ điều kiện', COMPLETE: 'Đầy đủ', PARTIAL: 'Có dữ liệu một phần',
  DECLARED: 'Đã khai báo (chờ duyệt)', RESOLVED: 'Đã xử lý',
  SAFETY_OBLIGATION: 'Nghĩa vụ an toàn tạm thời',
  SUPERVISORESCALATION: 'Leo thang Giám sát viên',
  SUPERVISOR_ESCALATION: 'Leo thang Giám sát viên',
  PROJECTMANAGERREVIEW: 'Rà soát Quản lý dự án',
  CREWSUPPLEMENT: 'Bổ sung từ Đội sửa chữa',
  REPAIR_CREW: 'Đội sửa chữa',
  PROJECT_MANAGER: 'Quản lý dự án',
  SUPERVISOR: 'Giám sát viên',
  AI_DETECT: 'Phát hiện lỗi AI',
  CRACK_WIDTH: 'Bề rộng vết nứt',
  CRACK_LENGTH: 'Chiều dài vết nứt',
  POTHOLE_AREA: 'Diện tích ổ gà',
  POTHOLE_DEPTH: 'Độ sâu ổ gà',
};
export const statusLabel = (code?: string) => statuses[code?.toUpperCase() ?? ''] ?? 'Chưa xác định';

const roles: Record<string,string> = {
  SUP: 'Giám sát viên', SUPERVISOR: 'Giám sát viên', PM: 'Quản lý dự án', PROJECT_MANAGER: 'Quản lý dự án',
  OPERATOR: 'Người điều khiển thiết bị bay', DRONE_OPERATOR: 'Người điều khiển thiết bị bay',
  CREW: 'Đội hiện trường', FIELD_CREW: 'Đội hiện trường', REPORTER: 'Người phản ánh',
  CITIZEN: 'Người dân', INVESTOR_REP: 'Đại diện chủ đầu tư', ADMIN: 'Quản trị viên',
};
export const roleLabel = (code?: string) => roles[code?.replace(/([a-z])([A-Z])/g,'$1_$2').toUpperCase() ?? ''] ?? 'Chưa có vai trò';

const defectTypes: Record<string,string> = {
  POTHOLE:'Ổ gà', ALLIGATOR_CRACK:'Nứt da cá sấu', LONGITUDINAL_CRACK:'Nứt dọc mặt đường',
  CRACK_LONGITUDINAL:'Nứt dọc mặt đường', CRACK_TRANSVERSE:'Nứt ngang mặt đường', CRACK_ALLIGATOR:'Nứt da cá sấu',
  OBLIQUE_CRACK:'Nứt xiên mặt đường', TRANSVERSE_CRACK:'Nứt ngang mặt đường', REPAIR_PATCH:'Vết vá',
  SURFACE:'Bề mặt đường', LEFT_EDGE:'Lề trái', RIGHT_EDGE:'Lề phải',
};
export const defectName = (code?: string | null) => defectTypes[code?.toUpperCase() ?? ''] ?? 'Chưa phân loại';

const reasons: Record<string,string> = {
  POSITION_EVIDENCE_NOT_AVAILABLE:'Thiếu minh chứng định vị',
  QUALITY_EVIDENCE_NOT_AVAILABLE:'Thiếu minh chứng chất lượng',
  SOURCE_NOT_EXTERNALLY_VERIFIED:'Nguồn chưa được xác minh',
  LIFECYCLE_AUTHORITY_SOURCE_NOT_VERIFIED:'Chưa xác minh hồ sơ làm căn cứ',
  OBLIGATION_INVENTORY_NOT_VERIFIED:'Chưa đối chiếu danh sách nghĩa vụ',
  HUY02_REPAIR_FACTS_UNAVAILABLE:'Chưa đủ dữ liệu sửa chữa',
  EMPTY_DENOMINATOR:'Chưa có đoạn để tính tỷ lệ', HUY01_REPORTING_READER_UNAVAILABLE:'Chưa đồng bộ dữ liệu nguồn',
  HUY_CASE_LIFECYCLE_NOT_INTEGRATED:'Dữ liệu vòng đời phản ánh chưa đầy đủ',
  MAPPED_ANH01_AUDITS_ONLY:'Chỉ có các thay đổi đã đối chiếu',
  HUY_TIMELINE_READER_UNAVAILABLE:'Chưa tổng hợp đủ lịch sử từ các nguồn',
  REPORTER_SPATIAL_SCOPE_UNAVAILABLE:'Thiếu phạm vi vị trí của phản ánh',
  LEGACY_SPATIAL_SCOPE_UNAVAILABLE:'Thiếu phạm vi vị trí của hồ sơ cũ',
  SOURCE_MANIFEST_UNREADABLE:'Chưa đọc được danh mục tệp nguồn',
  SOURCE_MANIFEST_METADATA_MISMATCH:'Thông tin danh mục tệp nguồn chưa khớp',
  SOURCE_FILES_NOT_VERIFIED:'Chưa xác minh đủ tệp nguồn',
  PER_RUN_VALUES_IN_DRILLDOWN:'Giá trị theo lượt nằm trong phần đối chiếu',
  MISSING_TELEMETRY:'Thiếu dữ liệu GPS',
  FRAME_LIMIT_EXCEEDED:'Lượt phân tích vượt giới hạn khung hình',
  PREVIEW_ENCODE_FAILED:'Chưa chuyển đổi được video để xem.',
  PREVIEW_AUDIO_POLICY_UNSET:'Bản xem của video có âm thanh chưa được hỗ trợ.',
  TEST_ONLY_SOURCE_NOT_EXECUTABLE:'Nguồn mô phỏng chỉ dùng để kiểm thử.',
  TEST_ONLY_MAPPING:'Nguồn mô phỏng chỉ dùng để kiểm thử.',
  COVERAGE_MAPPING_UNKNOWN:'Chưa có nguồn bàn giao xác nhận phạm vi.',
  ROAD_HANDOVER_MAPPING_UNKNOWN:'Chưa có nguồn bàn giao xác nhận phạm vi.',
  EXECUTION_WINDOW_EXPIRED:'Đã hết thời hạn thực hiện tính từ lần bắt đầu được xác minh.',
  EXECUTION_EXPIRED:'Đã hết thời hạn thực hiện theo quy định.',
  CURRENT_EXECUTION_AUTHORITY_DENIED:'Chưa có quyền thực hiện theo phân công hiện hành.',
  POLICY_UNAVAILABLE:'Chưa có quy định xử lý cấp bách phù hợp.',
  ASSESSMENT_REQUIRED:'Chưa có đánh giá trước sửa chữa.',
  FIRST_START_NOT_VERIFIED:'Chưa xác minh lần bắt đầu đầu tiên.',
  ASSESSMENT_SOURCE_OR_LOCATION_UNVERIFIED:'Chưa xác minh nguồn hoặc vị trí của đánh giá.',
  MEASUREMENT_SOURCE_MISMATCH:'Số đo không khớp với hồ sơ đánh giá.',
  STOP_CONDITION_OBSERVATION_UNKNOWN:'Chưa xác minh điều kiện phải dừng.',
  ASSIGNMENT_NOT_AUTHORIZED:'Chưa có quyền thực hiện theo phân công hiện hành.',
  CRS_UNVERIFIED:'Chưa xác minh hệ tọa độ của bản trình.',
  NO_WGS84_COORDINATES:'Bản trình chưa có tọa độ WGS84.',
  REPAIR_FACTS_UNAVAILABLE:'Chưa có dữ liệu hạng mục sửa chữa trong kỳ.',
  NOT_INTEGRATED:'Dữ liệu đang chờ đồng bộ từ phân hệ nguồn.',
  OUTSTANDING_MANDATORY_OBLIGATIONS:'Còn nghĩa vụ bắt buộc chưa hoàn tất.',
  CONSTRUCTION_NOT_CONFIRMED:'Chưa xác nhận hoàn thành thi công.',
  WARRANTY_NOT_RECORDED:'Chưa ghi nhận thời hạn bảo hành cho dự án.',
};
export const reasonLabel = (code: string) => {
  const text = code.trim();
  const key = text.toUpperCase();
  if (reasons[key]) return reasons[key];
  if (/^[A-Z0-9_]+$/.test(text) || /^[a-z\d]+(?:_[a-z\d]+)+$/i.test(text) || /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(text)) {
    return 'Cần bổ sung căn cứ xác minh';
  }
  return code;
};

const metrics: Record<string,string> = {
  repairAcceptanceRate:'Tỷ lệ nghiệm thu sửa chữa', surveyTasksByStatus:'Nhiệm vụ khảo sát',
  legacyUnclassified:'Hồ sơ cũ chưa phân loại', baselineCoverageByBand:'Phạm vi khảo sát cơ sở',
  verifiedSourceBytes:'Dung lượng nguồn đã xác minh', validationMetrics:'Kết quả kiểm tra dữ liệu',
  reportsReceived:'Phản ánh tiếp nhận', casesByStatus:'Hồ sơ phản ánh',
  projectDistinctDefects:'Khiếm khuyết trong dự án', matchedDistinctDefects:'Khiếm khuyết đã đối chiếu',
  explicitSharedParts:'Phần giao nhau đã ghi nhận', segmentRelatedDefects:'Khiếm khuyết theo đoạn',
  sourcedAllocatedQuantity:'Khối lượng đã phân bổ', sourcedUnallocatedQuantity:'Khối lượng chưa phân bổ',
  defectsByStatus:'Khiếm khuyết', repairItemsByStatus:'Hạng mục sửa chữa',
};
export const metricLabel = (code: string) => metrics[code] ?? 'Chỉ số dự án';

const dateTimeFmt = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hour12: false,
  timeZone: 'Asia/Ho_Chi_Minh',
});
const dateFmt = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit', month: '2-digit', year: 'numeric',
  timeZone: 'Asia/Ho_Chi_Minh',
});

/** Định dạng ngày giờ thống nhất toàn ứng dụng: dd/MM/yyyy HH:mm (giờ Việt Nam). */
export function formatDateTime(value?: string | number | null, fallback = 'Chưa có'): string {
  if (value === undefined || value === null || value === '') return fallback;
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  const parts = Object.fromEntries(dateTimeFmt.formatToParts(date).map(p => [p.type, p.value]));
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

/** Định dạng ngày thống nhất: dd/MM/yyyy (giờ Việt Nam). */
export function formatDate(value?: string | number | null, fallback = 'Chưa có'): string {
  if (value === undefined || value === null || value === '') return fallback;
  const raw = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())
    ? value.trim() + 'T00:00:00+07:00' : value;
  const date = typeof raw === 'number' ? new Date(raw) : new Date(raw);
  if (Number.isNaN(date.getTime())) return fallback;
  const parts = Object.fromEntries(dateFmt.formatToParts(date).map(p => [p.type, p.value]));
  return `${parts.day}/${parts.month}/${parts.year}`;
}

/** Định dạng khoảng cách tự động m / km theo chuẩn Việt Nam. */
export function formatDistance(meters?: number | null): string {
  if (meters === undefined || meters === null || !Number.isFinite(meters)) return 'Chưa có khoảng cách';
  if (Math.abs(meters) >= 1000) {
    return `${(meters / 1000).toLocaleString('vi-VN', {maximumFractionDigits: 2})} km`;
  }
  return `${meters.toLocaleString('vi-VN', {maximumFractionDigits: 1})} m`;
}

/** Định dạng dung lượng thân thiện (MB / GB) thay cho MiB. */
export function formatBytes(bytes?: number | null): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes)) return '—';
  if (bytes >= 1024 ** 3) return `${(bytes / (1024 ** 3)).toLocaleString('vi-VN', {maximumFractionDigits: 2})} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / (1024 ** 2)).toLocaleString('vi-VN', {maximumFractionDigits: 1})} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toLocaleString('vi-VN', {maximumFractionDigits: 1})} KB`;
  return `${bytes} B`;
}

/** Dọn tên tuyến/mã dự án khỏi chuỗi kỹ thuật thừa như "LineString" hay "PROJECT-PRJ-". */
export function cleanRouteName(name?: string | null): string {
  if (!name) return 'Tuyến dự án';
  return name.replace(/\bLineString\b\s*/gi, '').replace(/\s{2,}/g, ' ').trim() || 'Tuyến dự án';
}
export function cleanProjectCode(code?: string | null): string {
  if (!code) return '';
  return code.replace(/^PROJECT-(?=PRJ-)/i, '');
}

/** Tính tập tiền tố 4 ký tự bị trùng trong một danh sách ID để bật hiển thị 4 đầu…4 cuối. */
export function duplicatedPrefixes(ids: (string | undefined | null)[]): Set<string> {
  const counts = new Map<string, number>();
  const unique = new Set(ids.filter((id): id is string => Boolean(id)));
  for (const id of unique) {
    const p = id.slice(0, 4).toLowerCase();
    counts.set(p, (counts.get(p) ?? 0) + 1);
  }
  return new Set([...counts.entries()].filter(([, n]) => n > 1).map(([p]) => p));
}

export type DeadlineTone = 'overdue' | 'soon' | 'normal' | 'done';

/** Đánh giá trạng thái khẩn cấp của hạn nộp. */
export function deadlineMeta(iso?: string | null, status?: string): {text: string; tone: DeadlineTone; hint?: string} | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const text = formatDateTime(ms);
  const doneStates = new Set(['SUBMITTED', 'COMPLETED', 'CONFIRMED', 'CANCELLED', 'CANCELED', 'CLOSED', 'VERIFIED', 'PASSED']);
  if (status && doneStates.has(status.toUpperCase())) return {text, tone: 'done'};
  const diff = ms - Date.now();
  if (diff < 0) return {text, tone: 'overdue', hint: 'Quá hạn'};
  if (diff <= 48 * 3600 * 1000) return {text, tone: 'soon', hint: 'Sắp đến hạn'};
  return {text, tone: 'normal'};
}
