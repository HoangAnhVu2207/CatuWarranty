import {expect, test} from '@playwright/test';
import {
  cancelNotificationReadBatch,
  isNotificationReadBatchInFlight,
  loadNotifications,
  markAllNotificationsRead,
  NOTIFICATIONS_CHANGED_EVENT,
  ReadBatchError,
} from '../src/live/Inbox/notifications.api';

type FetchCall = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  signal?: AbortSignal | null;
};

function installMockEnv(handler: (call: FetchCall) => Promise<Response> | Response) {
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  const calls: FetchCall[] = [];
  let changeEvents = 0;

  const mockWindow = new EventTarget();
  mockWindow.addEventListener(NOTIFICATIONS_CHANGED_EVENT, () => {
    changeEvents += 1;
  });
  Object.defineProperty(globalThis, 'window', {value: mockWindow, configurable: true});

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    if (init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)) {
      for (const [k, v] of Object.entries(init.headers)) headers[k.toLowerCase()] = String(v);
    }
    const call: FetchCall = {
      url,
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      signal: init?.signal,
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;

  return {
    calls,
    getChangeEvents: () => changeEvents,
    restore: () => {
      cancelNotificationReadBatch();
      globalThis.fetch = originalFetch;
      Object.defineProperty(globalThis, 'window', {value: originalWindow, configurable: true});
    },
  };
}

const jsonRes = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json'}});

test.describe('notifications.api contract', () => {
  test('loadNotifications giữ nguyên asOf thô ở trang 1 và trang 2 chỉ truyền cursor', async () => {
    const rawAsOf = '2026-12-07T03:00:00.1234567Z';
    const env = installMockEnv(call => {
      if (call.url.includes('cursor=c2')) {
        return jsonRes({items: [{id: 'n2'}], asOf: '2026-12-07T03:00:05.0000000Z'});
      }
      return jsonRes({items: [{id: 'n1'}], nextCursor: 'c2', asOf: rawAsOf});
    });
    try {
      const result = await loadNotifications<{id: string}>(new AbortController().signal);
      expect(result.asOf).toBe(rawAsOf);
      expect(result.asOfValid).toBe(true);
      expect(result.items).toEqual([{id: 'n1'}, {id: 'n2'}]);
      expect(env.calls[1].url).toContain('cursor=c2');
      expect(env.calls[1].url).not.toContain('asOf');
    } finally {
      env.restore();
    }
  });

  test('signal đã abort trước khi gọi thì kết thúc ngay, không request, không event, không treo khóa', async () => {
    const env = installMockEnv(() => jsonRes({}));
    try {
      const controller = new AbortController();
      controller.abort();
      const result = await markAllNotificationsRead({
        through: '2026-12-07T03:00:00Z',
        signal: controller.signal,
      });
      expect(result.aborted).toBe(true);
      expect(result.updated).toBe(0);
      expect(env.calls).toHaveLength(0);
      expect(env.getChangeEvents()).toBe(0);
      expect(isNotificationReadBatchInFlight()).toBe(false);
    } finally {
      env.restore();
    }
  });

  test('từ chối gửi POST nếu thiếu hoặc malformed through', async () => {
    const env = installMockEnv(() => jsonRes({}));
    try {
      await expect(markAllNotificationsRead({through: undefined})).rejects.toBeInstanceOf(ReadBatchError);
      await expect(markAllNotificationsRead({through: 'not-a-date'})).rejects.toBeInstanceOf(ReadBatchError);
      expect(env.calls).toHaveLength(0);
      expect(env.getChangeEvents()).toBe(0);
    } finally {
      env.restore();
    }
  });

  test('multi-batch tái sử dụng through + snapshotVersion từ batch đầu và tạo Idempotency-Key mới', async () => {
    const rawAsOf = '2026-12-07T03:00:00.1234567Z';
    const serverThrough = '2026-12-07T03:00:00.1234567Z';
    let postCount = 0;
    const env = installMockEnv(call => {
      if (call.url.endsWith('/auth/web/csrf')) return jsonRes({requestToken: `csrf-${postCount + 1}`});
      if (call.url.endsWith('/notifications/read-batch')) {
        postCount += 1;
        if (postCount === 1) {
          return jsonRes({updated: 100, hasMore: true, through: serverThrough, snapshotVersion: 'snap-v1'});
        }
        return jsonRes({updated: 25, hasMore: false, through: serverThrough, snapshotVersion: 'snap-v1'});
      }
      return jsonRes({}, 404);
    });
    try {
      const result = await markAllNotificationsRead({through: rawAsOf, limit: 100});
      expect(result).toEqual({
        updated: 125,
        batches: 2,
        hasMore: false,
        through: serverThrough,
        snapshotVersion: 'snap-v1',
        aborted: false,
      });
      const posts = env.calls.filter(c => c.method === 'POST');
      expect(posts).toHaveLength(2);
      expect(posts[0].body).toEqual({through: rawAsOf, limit: 100});
      expect(posts[1].body).toEqual({through: serverThrough, limit: 100, snapshotVersion: 'snap-v1'});
      expect(posts[0].headers['idempotency-key']).toBeTruthy();
      expect(posts[1].headers['idempotency-key']).toBeTruthy();
      expect(posts[1].headers['idempotency-key']).not.toBe(posts[0].headers['idempotency-key']);
      expect(env.getChangeEvents()).toBe(1);
    } finally {
      env.restore();
    }
  });

  test('báo lỗi ReadBatchError khi hasMore=true nhưng updated=0 hoặc thiếu snapshotVersion (không thành công giả)', async () => {
    let scenario = 0;
    const env = installMockEnv(call => {
      if (call.url.endsWith('/auth/web/csrf')) return jsonRes({requestToken: 'csrf'});
      if (scenario === 0) {
        return jsonRes({updated: 0, hasMore: true, through: '2026-12-07T03:00:00Z', snapshotVersion: 'snap-1'});
      }
      return jsonRes({updated: 4, hasMore: true, through: '2026-12-07T03:00:00Z'});
    });
    try {
      await expect(markAllNotificationsRead({through: '2026-12-07T03:00:00Z'})).rejects.toMatchObject({
        name: 'ReadBatchError',
        partialUpdated: 0,
      });
      expect(env.getChangeEvents()).toBe(0);

      scenario = 1;
      await expect(markAllNotificationsRead({through: '2026-12-07T03:00:00Z'})).rejects.toMatchObject({
        name: 'ReadBatchError',
        partialUpdated: 4,
      });
      expect(env.getChangeEvents()).toBe(1);
    } finally {
      env.restore();
    }
  });

  test('báo lỗi ReadBatchError khi response malformed (hasMore không phải boolean, updated âm, through lỗi)', async () => {
    const payloads = [
      {updated: 1, hasMore: 'false', through: '2026-12-07T03:00:00Z'},
      {updated: -1, hasMore: false, through: '2026-12-07T03:00:00Z'},
      {updated: 1.5, hasMore: false, through: '2026-12-07T03:00:00Z'},
      {updated: 1, hasMore: false, through: 'invalid-through'},
    ];
    let idx = 0;
    const env = installMockEnv(call => {
      if (call.url.endsWith('/auth/web/csrf')) return jsonRes({requestToken: 'csrf'});
      return jsonRes(payloads[idx++]);
    });
    try {
      for (let i = 0; i < payloads.length; i++) {
        await expect(markAllNotificationsRead({through: '2026-12-07T03:00:00Z'})).rejects.toBeInstanceOf(ReadBatchError);
      }
      expect(env.getChangeEvents()).toBe(0);
    } finally {
      env.restore();
    }
  });

  test('partial progress: 403 phát 1 sự kiện refresh, 401 không phát sự kiện refresh', async () => {
    let postCount = 0;
    let failStatus = 403;
    const env = installMockEnv(call => {
      if (call.url.endsWith('/auth/web/csrf')) return jsonRes({requestToken: 'csrf'});
      postCount += 1;
      if (postCount % 2 === 1) {
        return jsonRes({updated: 3, hasMore: true, through: '2026-12-07T03:00:00Z', snapshotVersion: 'snap-1'});
      }
      return jsonRes({code: failStatus === 403 ? 'access_forbidden' : 'unauthorized'}, failStatus);
    });
    try {
      await expect(markAllNotificationsRead({through: '2026-12-07T03:00:00Z'})).rejects.toMatchObject({
        name: 'ReadBatchError',
        partialUpdated: 3,
        status: 403,
      });
      expect(env.getChangeEvents()).toBe(1);

      failStatus = 401;
      await expect(markAllNotificationsRead({through: '2026-12-07T03:00:00Z'})).rejects.toMatchObject({
        name: 'ReadBatchError',
        partialUpdated: 3,
        status: 401,
      });
      expect(env.getChangeEvents()).toBe(1);
    } finally {
      env.restore();
    }
  });

  test('single-flight lock ngăn gửi chồng request khi gọi đồng thời', async () => {
    let releaseCsrf!: () => void;
    const csrfGate = new Promise<void>(resolve => {
      releaseCsrf = resolve;
    });
    const env = installMockEnv(async call => {
      if (call.url.endsWith('/auth/web/csrf')) {
        await csrfGate;
        return jsonRes({requestToken: 'csrf'});
      }
      return jsonRes({updated: 2, hasMore: false, through: '2026-12-07T03:00:00Z', snapshotVersion: 'snap-1'});
    });
    try {
      const p1 = markAllNotificationsRead({through: '2026-12-07T03:00:00Z'});
      const p2 = markAllNotificationsRead({through: '2026-12-07T03:00:00Z'});
      expect(p1).toBe(p2);
      expect(isNotificationReadBatchInFlight()).toBe(true);
      releaseCsrf();
      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1.updated).toBe(2);
      expect(r2.updated).toBe(2);
      expect(env.calls.filter(c => c.method === 'POST')).toHaveLength(1);
      expect(isNotificationReadBatchInFlight()).toBe(false);
    } finally {
      env.restore();
    }
  });

  test('cancelNotificationReadBatch hủy giữa chừng và không xóa phiên mới', async () => {
    let postCount = 0;
    const env = installMockEnv(call => {
      if (call.url.endsWith('/auth/web/csrf')) return jsonRes({requestToken: 'csrf'});
      postCount += 1;
      cancelNotificationReadBatch();
      return jsonRes({updated: 5, hasMore: true, through: '2026-12-07T03:00:00Z', snapshotVersion: 'snap-1'});
    });
    try {
      const result = await markAllNotificationsRead({through: '2026-12-07T03:00:00Z'});
      expect(result.aborted).toBe(true);
      expect(postCount).toBe(1);
      expect(env.getChangeEvents()).toBe(0);
      expect(isNotificationReadBatchInFlight()).toBe(false);
    } finally {
      env.restore();
    }
  });
});
