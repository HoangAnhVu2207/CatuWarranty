export type RangePreset = 'all' | '24h' | '7d' | '30d';

export type CustomPeriod =
  | {kind: 'none'}
  | {kind: 'valid'; from: string; to: string; fromIso: string; toIso: string}
  | {kind: 'invalid'; rawFrom: string; rawTo: string; message: string};

export type RangeWindow = {
  fromIso?: string;
  toIso?: string;
};

export type ParsedActivityUrl = {
  preset: RangePreset;
  explicitRangeAll: boolean;
  period: CustomPeriod;
  metric: string;
  explicitType: string | null;
  effectiveType: string;
  q: string;
};

const VALID_PRESETS = new Set<string>(['all', '24h', '7d', '30d']);
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const CANONICAL_TYPE_LABELS: Record<string, string> = {
  survey: 'Nhiệm vụ khảo sát',
  case: 'Hồ sơ phản ánh',
  RepairItem: 'Hạng mục sửa chữa',
  RepairDecision: 'Quyết định sửa chữa',
  Report: 'Phản ánh',
  Defect: 'Khiếm khuyết',
  FieldInspectionTask: 'Nhiệm vụ hiện trường',
  SurveyDataVersion: 'Lượt nộp khảo sát',
  RoadSegment: 'Đoạn tuyến',
  RoadGeometryDraft: 'Bản nháp tuyến',
  DatasetAssessment: 'Đánh giá dữ liệu',
  AiVideoAttemptOutcome: 'Kết quả phân tích video AI',
  ProcessingJob: 'Tiến trình xử lý AI',
  Project: 'Dự án',
  OTHER: 'Đối tượng khác',
};

const SOURCE_TYPE_ALIASES: Record<string, string> = {
  SurveyTask: 'survey',
  SurveyRequest: 'survey',
  survey: 'survey',
  Case: 'case',
  IncidentCase: 'case',
  case: 'case',
};

export function normalizeSourceType(raw?: string | null): string {
  if (!raw) return 'OTHER';
  const trimmed = raw.trim();
  if (!trimmed) return 'OTHER';
  if (Object.hasOwn(SOURCE_TYPE_ALIASES, trimmed)) return SOURCE_TYPE_ALIASES[trimmed];
  if (Object.hasOwn(CANONICAL_TYPE_LABELS, trimmed)) return trimmed;
  return 'OTHER';
}

export function sourceTypeLabel(canonicalOrRaw?: string | null): string {
  if (!canonicalOrRaw) return '—';
  const canonical = normalizeSourceType(canonicalOrRaw);
  return CANONICAL_TYPE_LABELS[canonical] ?? 'Đối tượng khác';
}

export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

export const metricToDefaultType: Record<string, string> = {
  surveyTasksByStatus: 'survey',
  repairItemsByStatus: 'RepairItem',
  casesByStatus: 'case',
  defectsByStatus: 'Defect',
};

export function metricDefaultType(metric: string): string | undefined {
  return metricToDefaultType[metric];
}

export function normalizeTypeParam(raw: string | null): string | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase() === 'all') return 'ALL';
  return normalizeSourceType(trimmed);
}

function isRealCalendarDate(isoDate: string): boolean {
  const m = DATE_RE.exec(isoDate);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year
    && check.getUTCMonth() === month - 1
    && check.getUTCDate() === day;
}

export function parseCustomPeriod(rawFrom: string, rawTo: string): CustomPeriod {
  const from = rawFrom.trim();
  const to = rawTo.trim();
  if (!from && !to) return {kind: 'none'};
  if (!from || !to) {
    return {
      kind: 'invalid',
      rawFrom: from,
      rawTo: to,
      message: 'Khoảng ngày trên địa chỉ bị thiếu ngày bắt đầu hoặc ngày kết thúc. Đang tạm hiển thị Toàn kỳ.',
    };
  }
  if (!isRealCalendarDate(from) || !isRealCalendarDate(to)) {
    return {
      kind: 'invalid',
      rawFrom: from,
      rawTo: to,
      message: 'Khoảng ngày trên địa chỉ không hợp lệ. Đang tạm hiển thị Toàn kỳ.',
    };
  }
  if (from > to) {
    return {
      kind: 'invalid',
      rawFrom: from,
      rawTo: to,
      message: 'Ngày bắt đầu đang lớn hơn ngày kết thúc. Đang tạm hiển thị Toàn kỳ.',
    };
  }
  return {
    kind: 'valid',
    from,
    to,
    fromIso: new Date(`${from}T00:00:00+07:00`).toISOString(),
    toIso: new Date(`${to}T23:59:59.999+07:00`).toISOString(),
  };
}

export function parseActivityUrl(queryString: string): ParsedActivityUrl {
  const params = new URLSearchParams(queryString);
  const rawRange = params.get('range');
  const rawFrom = params.get('from') ?? '';
  const rawTo = params.get('to') ?? '';
  const metric = (params.get('metric') ?? '').trim();
  const explicitType = normalizeTypeParam(params.get('type'));
  const q = params.get('q') ?? '';
  const period = parseCustomPeriod(rawFrom, rawTo);

  let preset: RangePreset = 'all';
  let explicitRangeAll = false;
  if (period.kind === 'none' && rawRange && VALID_PRESETS.has(rawRange)) {
    preset = rawRange as RangePreset;
    if (preset === 'all') explicitRangeAll = true;
  }

  const effectiveType = explicitType !== null
    ? explicitType
    : (metricDefaultType(metric) ?? 'ALL');

  return {
    preset,
    explicitRangeAll,
    period,
    metric,
    explicitType,
    effectiveType,
    q,
  };
}

export function serializeActivityUrl(state: {
  preset: RangePreset;
  explicitRangeAll: boolean;
  from: string;
  to: string;
  preserveRawRange?: string | null;
  metric: string;
  explicitType: string | null;
  q: string;
}): string {
  const params = new URLSearchParams();
  if (state.metric) params.set('metric', state.metric);
  if (state.from || state.to) {
    if (state.from) params.set('from', state.from);
    if (state.to) params.set('to', state.to);
    if (state.preserveRawRange) params.set('range', state.preserveRawRange);
  } else if (state.preset !== 'all') {
    params.set('range', state.preset);
  } else if (state.explicitRangeAll && state.metric) {
    params.set('range', 'all');
  }
  if (state.explicitType !== null) {
    if (state.explicitType === 'ALL') {
      if (metricDefaultType(state.metric)) params.set('type', 'all');
    } else {
      params.set('type', state.explicitType);
    }
  }
  if (state.q.trim()) params.set('q', state.q);
  return params.toString();
}

export function buildPeriodKey(preset: RangePreset, period: CustomPeriod): string {
  if (period.kind === 'valid') return `custom:${period.from}..${period.to}`;
  return `preset:${preset}`;
}

export function buildFrozenRangeWindow(preset: RangePreset, period: CustomPeriod, nowMs = Date.now()): RangeWindow {
  if (period.kind === 'valid') {
    return {fromIso: period.fromIso, toIso: period.toIso};
  }
  if (preset === 'all') return {};
  const ms = preset === '24h' ? 86_400_000 : preset === '7d' ? 7 * 86_400_000 : 30 * 86_400_000;
  return {
    fromIso: new Date(nowMs - ms).toISOString(),
    toIso: new Date(nowMs).toISOString(),
  };
}

export function buildTimelinePath(project: string, window: RangeWindow, cursor?: string): string {
  const args = new URLSearchParams();
  if (window.fromIso && window.toIso) {
    args.set('from', window.fromIso);
    args.set('to', window.toIso);
  }
  args.set('aggregateType', 'Project');
  args.set('aggregateId', project);
  args.set('pageSize', '40');
  if (cursor) args.set('cursor', cursor);
  return `/projects/${encodeURIComponent(project)}/reports/timeline?${args.toString()}`;
}

export const presetLabels: Record<RangePreset, string> = {
  all: 'Toàn kỳ',
  '24h': '24 giờ qua',
  '7d': '7 ngày',
  '30d': '30 ngày',
};

const UUID_EXACT_RE = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const TECH_TOKEN_RE = /^(?:[A-Z][A-Z0-9]*_[A-Z0-9_]+|[a-z]+:[a-z0-9._-]+|worker[-_][a-z0-9._-]+)$/i;
const SYSTEM_ACTOR_SET = new Set(['system', 'worker', 'ai_worker', 'background_worker', 'scheduler', 'anonymous']);

/**
 * Chuẩn hóa tên người thực hiện: không lộ UUID hoặc mã kỹ thuật hệ thống;
 * giữ nguyên tên người dùng hợp lệ (kể cả viết hoa hoặc không dấu).
 */
export function formatActorDisplay(actorDisplay?: string | null): string {
  if (!actorDisplay) return 'Hệ thống';
  const trimmed = actorDisplay.trim();
  if (!trimmed) return 'Hệ thống';
  if (SYSTEM_ACTOR_SET.has(trimmed.toLowerCase())) return 'Hệ thống';
  if (UUID_EXACT_RE.test(trimmed)) return 'Hệ thống';
  if (!trimmed.includes(' ') && TECH_TOKEN_RE.test(trimmed)) return 'Hệ thống';
  return trimmed;
}

const KNOWN_SUMMARY_MAP: Record<string, string> = {
  'Survey task workflow recorded.': 'Đã ghi nhận cập nhật luồng nhiệm vụ khảo sát.',
  'Dataset submitted.': 'Kỹ thuật bay đã nộp bộ dữ liệu khảo sát.',
  'AI processing workflow event recorded.': 'Đã ghi nhận bước xử lý của tiến trình AI.',
  'Case workflow event recorded.': 'Đã ghi nhận cập nhật luồng xử lý hồ sơ phản ánh.',
  'Incident case workflow recorded.': 'Đã ghi nhận cập nhật luồng xử lý hồ sơ phản ánh.',
  'Field inspection workflow recorded.': 'Đã ghi nhận cập nhật luồng nhiệm vụ hiện trường.',
  'Road geometry draft updated.': 'Đã ghi nhận cập nhật bản nháp tim tuyến.',
  'Geometry draft submitted.': 'Đã trình duyệt bản nháp tim tuyến.',
};

/**
 * Việt hóa mẫu tóm tắt hệ thống đã biết và fallback gọn cho mã/lỗi kỹ thuật lạ;
 * tôn trọng và giữ nguyên ghi chú do con người nhập (kể cả không dấu hoặc viết hoa).
 */
export function formatActivitySummary(summary?: string | null, action?: string): string {
  if (!summary) return '—';
  const trimmed = summary.trim();
  if (!trimmed) return '—';
  if (trimmed === 'Persisted worker terminal outcome; no human executor is recorded.') {
    if (action?.toLowerCase().includes('fail')) return 'Tiến trình AI ghi nhận lỗi khi xử lý và đã lưu kết quả tự động.';
    return 'Hệ thống AI đã tự động lưu kết quả phân tích hoàn tất.';
  }
  if (trimmed.startsWith('Repair workflow event recorded')) {
    return 'Đã ghi nhận cập nhật luồng xử lý hạng mục sửa chữa.';
  }
  if (Object.hasOwn(KNOWN_SUMMARY_MAP, trimmed)) {
    return KNOWN_SUMMARY_MAP[trimmed];
  }
  if (UUID_EXACT_RE.test(trimmed)) {
    return 'Hệ thống đã ghi nhận cập nhật nghiệp vụ.';
  }
  if (!trimmed.includes(' ') && /^[A-Z][A-Z0-9_.-]{3,}$/.test(trimmed) && (trimmed.includes('_') || trimmed.includes('.'))) {
    return 'Hệ thống đã ghi nhận cập nhật kỹ thuật.';
  }
  if (/^(?:HTTP\s+\d{3}\b|System\.[A-Za-z]+Exception\b|Error:\s)/i.test(trimmed)) {
    return 'Hệ thống đã ghi nhận thông báo kỹ thuật.';
  }
  return trimmed;
}
