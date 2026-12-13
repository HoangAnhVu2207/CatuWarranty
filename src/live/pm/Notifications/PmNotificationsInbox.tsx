import {useEffect, useMemo, useState, useSyncExternalStore} from 'react';
import {ArrowLeft, Check, CheckCheck, RefreshCw} from 'lucide-react';
import {errorText, writeJson} from '../../core/http';
import {formatDateTime} from '../../core/labels';
import {usePreviewConfig} from '../../core/preview';
import {useResource} from '../../core/resource';
import {
  getNotificationReadBatchState,
  isNotificationReadBatchInFlight,
  loadNotifications,
  markAllNotificationsRead,
  notifyNotificationsChanged,
  subscribeNotificationReadBatchState,
  subscribeNotificationsChanged,
} from '../../Inbox/notifications.api';
import {DataTable} from '../../shared/DataTable/DataTable';
import {PageHeader} from '../../shared/PageHeader/PageHeader';
import {StatusPill} from '../../shared/RecordMeta/RecordMeta';
import {ResourceState} from '../../shared/ResourceState/ResourceState';
import {SearchInput} from '../../shared/SearchInput/SearchInput';
import {PM_DASHBOARD_HASH, pmNotificationHash} from '../pmNavigation';

type NoticeRow = {
  notificationId?: string;
  id?: string;
  title?: string;
  message?: string;
  occurredAt?: string;
  createdAt?: string;
  read?: boolean;
  readAt?: string | null;
  version?: string;
};

const rowId = (n: NoticeRow) => n.notificationId || n.id || '';
const isRead = (n: NoticeRow) => Boolean(n.read || n.readAt);

export function PmNotificationsInbox({
  queryString,
  onQueryChange,
}: {
  queryString: string;
  onQueryChange: (next: string, mode?: 'push' | 'replace') => void;
}) {
  const {capabilities} = usePreviewConfig();
  const list = useResource('pm-notifications-inbox', signal => loadNotifications<NoticeRow>(signal));
  const batchState = useSyncExternalStore(subscribeNotificationReadBatchState, getNotificationReadBatchState);
  const [busyOne, setBusyOne] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => subscribeNotificationsChanged(() => list.retry()), [list.retry]);

  const params = new URLSearchParams(queryString.replace(/^\?/, ''));
  const unreadOnly = params.get('unread') === '1';
  const search = params.get('q') ?? '';

  function updateQuery(nextUnread: boolean, nextSearch: string, mode: 'push' | 'replace' = 'replace') {
    const next = new URLSearchParams(queryString.replace(/^\?/, ''));
    if (nextUnread) next.set('unread', '1');
    else next.delete('unread');
    if (nextSearch.trim()) next.set('q', nextSearch);
    else next.delete('q');
    onQueryChange(next.toString(), mode);
  }

  const items = list.data?.items ?? [];
  const unreadCount = useMemo(() => items.filter(n => !isRead(n)).length, [items]);
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter(row => {
      if (unreadOnly && isRead(row)) return false;
      if (!needle) return true;
      return `${row.title ?? ''} ${row.message ?? ''}`.toLowerCase().includes(needle);
    });
  }, [items, unreadOnly, search]);

  async function markOneRead(row: NoticeRow) {
    const id = rowId(row);
    if (!id || !row.version || !capabilities.markNotificationRead || busyOne || isNotificationReadBatchInFlight()) return;
    setActionError('');
    setBusyOne(id);
    try {
      await writeJson(`/notifications/${encodeURIComponent(id)}/read`, 'POST', '{}', crypto.randomUUID(), row.version);
      notifyNotificationsChanged();
      list.retry();
    } catch (cause) {
      setActionError(errorText(cause));
    } finally {
      setBusyOne('');
    }
  }

  async function markAll() {
    if (!capabilities.markNotificationRead || !list.data?.asOf || !list.data.asOfValid || isNotificationReadBatchInFlight()) return;
    setActionError('');
    try {
      await markAllNotificationsRead({through: list.data.asOf});
      list.retry();
    } catch (cause) {
      setActionError(errorText(cause));
    }
  }

  const routeReady = Boolean(list.data !== undefined || list.error);

  return <section className="stack pmReview" aria-label="Hộp thư thông báo Quản lý dự án" data-route-ready={String(routeReady)}>
    <a className="supBack" href={PM_DASHBOARD_HASH}>
      <ArrowLeft size={16} aria-hidden="true"/> Tổng quan Quản lý dự án
    </a>
    <PageHeader
      title="Thông báo"
      subtitle="Theo dõi thông báo nghiệp vụ theo phạm vi phân công và mở thẳng hồ sơ nguồn."
      actions={
        <div className="pmReviewControls">
          {capabilities.markNotificationRead && unreadCount > 0 && list.data?.asOfValid && (
            <button type="button" className="secondary" disabled={batchState.inFlight || Boolean(busyOne)} onClick={() => void markAll()}>
              <CheckCheck size={15} aria-hidden="true"/>
              {batchState.inFlight ? 'Đang cập nhật…' : 'Đánh dấu tất cả đã đọc'}
            </button>
          )}
          <button type="button" className="secondary" onClick={list.retry}>
            <RefreshCw size={15} aria-hidden="true"/> Làm mới
          </button>
        </div>
      }
    />
    <section className="card pmReviewCard">
      <div className="pmReviewControls">
        <label>Trạng thái đọc
          <select aria-label="Lọc trạng thái đọc thông báo" value={unreadOnly ? 'unread' : 'all'}
            onChange={event => updateQuery(event.target.value === 'unread', search, 'push')}>
            <option value="all">Tất cả ({items.length})</option>
            <option value="unread">Chưa đọc ({unreadCount})</option>
          </select>
        </label>
        <SearchInput
          ariaLabel="Tìm kiếm thông báo"
          placeholder="Tìm theo tiêu đề hoặc nội dung…"
          value={search}
          onChange={value => updateQuery(unreadOnly, value, 'replace')}
        />
      </div>
      {actionError && <p role="alert">{actionError}</p>}
      <ResourceState state={list} loading="Đang tải danh sách thông báo…"/>
      {list.data && (
        <DataTable
          rows={filtered}
          rowKey={row => rowId(row) || `${row.title ?? 'notice'}-${row.createdAt ?? row.occurredAt ?? ''}`}
          ariaLabel="Danh sách thông báo"
          emptyTitle={unreadOnly || search ? 'Không có thông báo phù hợp bộ lọc.' : 'Chưa có thông báo nào.'}
          columns={[
            {key: 'title', header: 'Thông báo', mobilePrimary: true, render: row => (
              <div>
                <strong>{row.title || 'Thông báo hệ thống'}</strong>
                {row.message && <p>{row.message}</p>}
              </div>
            )},
            {key: 'time', header: 'Thời điểm', render: row => <span className="pmReviewNumber">{formatDateTime(row.occurredAt ?? row.createdAt)}</span>},
            {key: 'state', header: 'Trạng thái', render: row => (
              <StatusPill tone={isRead(row) ? 'neutral' : 'wait'}>{isRead(row) ? 'Đã đọc' : 'Chưa đọc'}</StatusPill>
            )},
            {key: 'actions', header: 'Thao tác', render: row => {
              const id = rowId(row);
              return <div className="pmReviewControls">
                {id && <a className="secondary" href={pmNotificationHash(id)}>Mở hồ sơ</a>}
                {capabilities.markNotificationRead && !isRead(row) && row.version && (
                  <button type="button" className="secondary" disabled={busyOne === id || batchState.inFlight} onClick={() => void markOneRead(row)}>
                    <Check size={14} aria-hidden="true"/> Đã đọc
                  </button>
                )}
              </div>;
            }},
          ]}
        />
      )}
    </section>
  </section>;
}
