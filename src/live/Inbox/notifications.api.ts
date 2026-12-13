import {ApiError, errorText, request} from '../core/http';

export const NOTIFICATIONS_CHANGED_EVENT = 'rg-notifications-changed';
const MAX_BATCHES = 100;
const ISO_DATETIME_WITH_TZ = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export type NotificationsPageResult<T> = {
  items: T[];
  asOf?: string;
  asOfValid: boolean;
};

export type ReadBatchProgress = {
  updated: number;
  batches: number;
  hasMore: boolean;
};

export type ReadBatchState = {
  inFlight: boolean;
  updated: number;
};

export type ReadBatchResult = {
  updated: number;
  batches: number;
  hasMore: boolean;
  through: string;
  snapshotVersion?: string;
  aborted: boolean;
};

export type ReadBatchOptions = {
  through?: string;
  limit?: number;
  signal?: AbortSignal;
  onProgress?: (progress: ReadBatchProgress) => void;
};

type NotificationsPageResponse<T> = {
  items: T[];
  nextCursor?: string | null;
  asOf?: string | null;
};

type ReadBatchResponse = {
  updated: unknown;
  hasMore: unknown;
  through?: unknown;
  snapshotVersion?: unknown;
};

export class ReadBatchError extends Error {
  readonly partialUpdated: number;
  readonly batches: number;
  readonly status?: number;
  readonly cause?: unknown;

  constructor(partialUpdated: number, batches: number, cause?: unknown, status?: number) {
    const detail = errorText(cause);
    const message = partialUpdated > 0
      ? `Đã đánh dấu ${partialUpdated} thông báo trước khi gặp lỗi: ${detail}`
      : detail;
    super(message);
    this.name = 'ReadBatchError';
    this.partialUpdated = partialUpdated;
    this.batches = batches;
    this.status = status;
    this.cause = cause;
  }
}

export function isValidAsOf(value: unknown): value is string {
  return typeof value === 'string'
    && ISO_DATETIME_WITH_TZ.test(value)
    && Number.isFinite(Date.parse(value));
}

export function notifyNotificationsChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(NOTIFICATIONS_CHANGED_EVENT));
  }
}

export function subscribeNotificationsChanged(handler: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, handler);
  return () => window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, handler);
}

export async function loadNotifications<T>(signal: AbortSignal): Promise<NotificationsPageResult<T>> {
  const items: T[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  let asOf: string | undefined;
  let isFirstPage = true;

  do {
    const query = new URLSearchParams({limit: '100'});
    if (cursor) query.set('cursor', cursor);
    const page = await request<NotificationsPageResponse<T>>('/notifications?' + query, {signal});
    if (!Array.isArray(page.items)) throw Error('API thiếu danh sách kết quả');
    if (isFirstPage) {
      asOf = typeof page.asOf === 'string' ? page.asOf : undefined;
      isFirstPage = false;
    }
    items.push(...page.items);
    cursor = page.nextCursor || null;
    if (cursor && seen.has(cursor)) throw Error('API trả lại cùng trang dữ liệu');
    if (cursor) seen.add(cursor);
  } while (cursor);

  return {items, asOf, asOfValid: isValidAsOf(asOf)};
}

let sessionGeneration = 0;
let nextRunId = 0;
let activeRunId = 0;
let activeController: AbortController | null = null;
let inFlightReadBatch: Promise<ReadBatchResult> | null = null;
let readBatchState: ReadBatchState = {inFlight: false, updated: 0};
const stateListeners = new Set<() => void>();

function setReadBatchState(next: ReadBatchState): void {
  if (readBatchState.inFlight === next.inFlight && readBatchState.updated === next.updated) return;
  readBatchState = next;
  for (const listener of stateListeners) listener();
}

export function getNotificationReadBatchState(): ReadBatchState {
  return readBatchState;
}

export function subscribeNotificationReadBatchState(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => stateListeners.delete(listener);
}

export function cancelNotificationReadBatch(): void {
  sessionGeneration += 1;
  activeRunId = 0;
  activeController?.abort();
  activeController = null;
  inFlightReadBatch = null;
  setReadBatchState({inFlight: false, updated: 0});
}

export function isNotificationReadBatchInFlight(): boolean {
  return inFlightReadBatch !== null;
}

function clampLimit(limit?: number): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) return 100;
  return Math.min(100, Math.max(1, Math.trunc(limit)));
}

function parseBatchResponse(res: unknown): {
  updated: number;
  hasMore: boolean;
  through: string;
  snapshotVersion?: string;
} {
  if (!res || typeof res !== 'object') {
    throw new Error('Phản hồi đánh dấu thông báo từ máy chủ không hợp lệ.');
  }
  const data = res as ReadBatchResponse;
  if (typeof data.hasMore !== 'boolean') {
    throw new Error('Phản hồi đánh dấu thông báo từ máy chủ không hợp lệ.');
  }
  if (typeof data.updated !== 'number' || !Number.isInteger(data.updated) || data.updated < 0) {
    throw new Error('Phản hồi đánh dấu thông báo từ máy chủ không hợp lệ.');
  }
  if (!isValidAsOf(data.through)) {
    throw new Error('Máy chủ không trả mốc thời gian hợp lệ cho lượt đánh dấu thông báo.');
  }
  const snapshotVersion = typeof data.snapshotVersion === 'string' && data.snapshotVersion.trim().length > 0
    ? data.snapshotVersion
    : undefined;
  return {
    updated: data.updated,
    hasMore: data.hasMore,
    through: data.through,
    snapshotVersion,
  };
}

export function markAllNotificationsRead(options: ReadBatchOptions): Promise<ReadBatchResult> {
  if (options.signal?.aborted) {
    return Promise.resolve({
      updated: 0,
      batches: 0,
      hasMore: true,
      through: typeof options.through === 'string' ? options.through : '',
      aborted: true,
    });
  }

  if (inFlightReadBatch) return inFlightReadBatch;

  if (!isValidAsOf(options.through)) {
    return Promise.reject(
      new ReadBatchError(
        0,
        0,
        new Error('Không xác định được mốc thời gian thông báo từ máy chủ. Hãy tải lại danh sách rồi thử lại.'),
      ),
    );
  }

  const limit = clampLimit(options.limit);
  const controller = new AbortController();
  const generation = sessionGeneration;
  const runId = ++nextRunId;
  activeRunId = runId;
  activeController = controller;
  setReadBatchState({inFlight: true, updated: 0});
  const signal = options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal;
  const isStale = () => signal.aborted || generation !== sessionGeneration;

  let currentThrough = options.through;
  let snapshotVersion: string | undefined;
  let totalUpdated = 0;
  let batches = 0;

  const run = (async (): Promise<ReadBatchResult> => {
    try {
      while (true) {
        if (isStale()) {
          return {updated: totalUpdated, batches, hasMore: true, through: currentThrough, snapshotVersion, aborted: true};
        }

        const {requestToken} = await request<{requestToken: string}>('/auth/web/csrf', {signal});
        if (isStale()) {
          return {updated: totalUpdated, batches, hasMore: true, through: currentThrough, snapshotVersion, aborted: true};
        }

        const payload: Record<string, unknown> = batches === 0
          ? {through: currentThrough, limit}
          : {through: currentThrough, limit, snapshotVersion};

        const rawRes = await request<ReadBatchResponse>('/notifications/read-batch', {
          method: 'POST',
          signal,
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN': requestToken,
            'Idempotency-Key': crypto.randomUUID(),
          },
          body: JSON.stringify(payload),
        });

        if (isStale()) {
          return {updated: totalUpdated, batches, hasMore: true, through: currentThrough, snapshotVersion, aborted: true};
        }

        const parsed = parseBatchResponse(rawRes);
        totalUpdated += parsed.updated;
        batches += 1;

        if (batches === 1) {
          currentThrough = parsed.through;
          snapshotVersion = parsed.snapshotVersion;
        }

        if (!parsed.hasMore) {
          setReadBatchState({inFlight: true, updated: totalUpdated});
          options.onProgress?.({updated: totalUpdated, batches, hasMore: false});
          break;
        }

        if (parsed.updated <= 0) {
          throw new Error('Máy chủ không xử lý thêm thông báo nào dù vẫn còn trang tiếp theo. Hãy tải lại danh sách rồi thử lại.');
        }
        if (!snapshotVersion) {
          throw new Error('Máy chủ không trả mã phiên đồng bộ để tiếp tục đánh dấu thông báo. Hãy tải lại danh sách rồi thử lại.');
        }
        if (batches >= MAX_BATCHES) {
          throw new Error('Số lượt đánh dấu thông báo vượt quá giới hạn cho phép. Hãy tải lại danh sách rồi thử lại.');
        }

        setReadBatchState({inFlight: true, updated: totalUpdated});
        options.onProgress?.({updated: totalUpdated, batches, hasMore: true});
      }

      if (!isStale()) {
        notifyNotificationsChanged();
      }
      return {updated: totalUpdated, batches, hasMore: false, through: currentThrough, snapshotVersion, aborted: false};
    } catch (error) {
      if (isStale()) {
        return {updated: totalUpdated, batches, hasMore: true, through: currentThrough, snapshotVersion, aborted: true};
      }
      const status = error instanceof ApiError ? error.status : undefined;
      if (totalUpdated > 0 && status !== 401) {
        notifyNotificationsChanged();
      }
      throw new ReadBatchError(totalUpdated, batches, error, status);
    } finally {
      if (activeRunId === runId) {
        activeRunId = 0;
        activeController = null;
        inFlightReadBatch = null;
        setReadBatchState({inFlight: false, updated: 0});
      }
    }
  })();

  inFlightReadBatch = run;
  return run;
}
