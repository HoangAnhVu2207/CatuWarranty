import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {useGSAP} from '@gsap/react';
import {gsap} from 'gsap';
import {Bell, Check, CheckCheck, ExternalLink} from 'lucide-react';
import {errorText, writeJson} from '../../core/http';
import {useResource} from '../../core/resource';
import {formatDateTime} from '../../core/labels';
import {workspaceHref} from '../../core/navigation';
import {usePreviewConfig} from '../../core/preview';
import {
  cancelNotificationReadBatch,
  getNotificationReadBatchState,
  isNotificationReadBatchInFlight,
  loadNotifications,
  markAllNotificationsRead,
  notifyNotificationsChanged,
  subscribeNotificationReadBatchState,
  subscribeNotificationsChanged,
  type NotificationsPageResult,
} from '../../Inbox/notifications.api';
import './NotificationBell.scss';

type NoticeRow = {
  notificationId?: string;
  id?: string;
  title?: string;
  message?: string;
  eventType?: string;
  occurredAt?: string;
  createdAt?: string;
  read?: boolean;
  readAt?: string | null;
  version?: string;
};

const rowId = (n: NoticeRow) => n.notificationId || n.id || '';
const isRead = (n: NoticeRow) => Boolean(n.read || n.readAt);

export function NotificationBell({project, active, noticeHref, viewAllHref}: {
  project: string;
  active: boolean;
  noticeHref?: (id: string) => string;
  viewAllHref?: string | null;
}) {
  const {capabilities} = usePreviewConfig();
  const [open, setOpen] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [busyOne, setBusyOne] = useState(false);
  const [actionError, setActionError] = useState('');
  const [retained, setRetained] = useState<NotificationsPageResult<NoticeRow>>();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLElement>(null);
  const markAllBtn = useRef<HTMLButtonElement>(null);
  const pendingFocusRestore = useRef(false);

  const batchState = useSyncExternalStore(subscribeNotificationReadBatchState, getNotificationReadBatchState);
  const busy = busyOne || batchState.inFlight;
  const list = useResource('bell-notifications', signal => loadNotifications<NoticeRow>(signal));
  useEffect(() => {
    if (list.data) setRetained(list.data);
  }, [list.data]);
  useEffect(() => subscribeNotificationsChanged(() => list.retry()), [list.retry]);
  useEffect(() => () => cancelNotificationReadBatch(), []);

  const data = list.data ?? retained;
  const staleSnapshot = Boolean(retained && list.data === undefined);
  const items = data?.items ?? [];
  const asOf = data?.asOf;
  const asOfValid = data?.asOfValid ?? false;
  const unreadCount = items.filter(n => !isRead(n)).length;
  const shown = (unreadOnly ? items.filter(n => !isRead(n)) : items).slice(0, 12);

  useEffect(() => {
    if (unreadCount === 0 && pendingFocusRestore.current) {
      pendingFocusRestore.current = false;
      if (open) popup.current?.focus({preventScroll: true});
    }
  }, [unreadCount, open]);

  useEffect(() => {
    if (!open) return;
    popup.current?.focus({preventScroll: true});
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !wrap.current?.contains(e.target)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useGSAP(() => {
    if (!open || !popup.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    gsap.from(popup.current, {y: -6, opacity: 0, duration: 0.16, ease: 'power2.out', clearProps: 'transform,opacity'});
  }, {scope: wrap, dependencies: [open]});

  async function markOne(item: NoticeRow) {
    const id = rowId(item);
    if (!id || busy || staleSnapshot || isNotificationReadBatchInFlight()) return;
    setBusyOne(true); setActionError('');
    try {
      await writeJson('/notifications/' + encodeURIComponent(id) + '/read', 'POST', '{}', crypto.randomUUID(), item.version);
      notifyNotificationsChanged();
    } catch (e) {
      setActionError(errorText(e));
    } finally { setBusyOne(false); }
  }

  async function markAll() {
    if (busy || staleSnapshot || !unreadCount || !asOfValid || !asOf || isNotificationReadBatchInFlight()) return;
    pendingFocusRestore.current = document.activeElement === markAllBtn.current;
    setActionError('');
    try {
      const result = await markAllNotificationsRead({
        through: asOf,
        limit: 100,
      });
      if (result.aborted) {
        pendingFocusRestore.current = false;
        return;
      }
      if (document.activeElement !== markAllBtn.current) {
        pendingFocusRestore.current = false;
      }
    } catch (e) {
      pendingFocusRestore.current = false;
      setActionError(errorText(e));
    }
  }

  return <div className="supBellWrap" ref={wrap}>
    <button ref={button} type="button" className={'supIconButton supBellBtn' + (active ? ' isActive' : '')}
      aria-label={unreadCount ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo'}
      aria-expanded={open} aria-controls={open ? 'sup-notif-popover' : undefined}
      title="Thông báo" onClick={() => setOpen(v => !v)}>
      <Bell size={20} aria-hidden="true"/>
      {unreadCount > 0 && <span className="supBellDot" aria-hidden="true">{unreadCount > 9 ? '9+' : unreadCount}</span>}
    </button>

    {open && <section id="sup-notif-popover" ref={popup} tabIndex={-1} className="supBellPopover" aria-label="Thông báo gần đây">
      <header className="supBellHead">
        <div>
          <h2>Thông báo</h2>
          <span>{unreadCount} chưa đọc</span>
        </div>
        <div className="supBellTabs" role="group" aria-label="Lọc thông báo">
          <button type="button" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>Tất cả</button>
          <button type="button" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>Chưa đọc</button>
        </div>
      </header>

      {capabilities.markNotificationRead && unreadCount > 0 && <div className="supBellBar">
        <button ref={markAllBtn} type="button" className="secondary supBellReadAll"
          data-testid="bell-mark-all-read"
          aria-disabled={busy || staleSnapshot || !asOfValid}
          title={!asOfValid ? 'Thiếu mốc thời gian từ máy chủ, hãy tải lại danh sách' : undefined}
          onBlur={() => { if (busy || staleSnapshot) pendingFocusRestore.current = false; }}
          onClick={() => void markAll()}>
          <CheckCheck size={14} aria-hidden="true"/>{batchState.inFlight ? (batchState.updated > 0 ? `Đang xử lý… (${batchState.updated})` : 'Đang xử lý…') : 'Đánh dấu tất cả đã đọc'}
        </button>
      </div>}

      {data && unreadCount > 0 && !asOfValid && (
        <p className="supBellError" role="alert">
          Chưa nhận được mốc thời gian hợp lệ từ máy chủ.{' '}
          <button type="button" className="secondary" onClick={list.retry}>Thử lại</button>
        </p>
      )}
      {data && list.error && (
        <p className="supBellError" role="alert">
          {list.error}{' '}
          <button type="button" className="secondary" onClick={list.retry}>Thử lại</button>
        </p>
      )}
      {actionError && <p className="supBellError" role="alert">{actionError}</p>}

      <div className="supBellList">
        {data === undefined && !list.error && <p className="supBellEmpty" role="status">Đang tải thông báo…</p>}
        {data === undefined && list.error && <div className="supBellEmpty" role="alert">
          Chưa tải được thông báo. <button type="button" className="secondary" onClick={list.retry}>Thử lại</button>
        </div>}
        {data && !shown.length && <p className="supBellEmpty">
          {unreadOnly ? 'Không có thông báo chưa đọc.' : 'Bạn chưa có thông báo.'}
        </p>}
        {shown.map(item => {
          const id = rowId(item);
          const unread = !isRead(item);
          return <article key={id} className={'supBellItem' + (unread ? ' isUnread' : '')}>
            <span className="supBellIndicator" aria-hidden="true"/>
            <a className="supBellItemLink" href={noticeHref?.(id) ?? workspaceHref(project, 'notifications/' + id)} onClick={() => setOpen(false)}>
              <strong>{item.title || 'Thông báo hệ thống'}</strong>
              {item.message && item.message !== item.title && <p>{item.message}</p>}
              <time>{formatDateTime(item.occurredAt || item.createdAt)}</time>
            </a>
            {capabilities.markNotificationRead && unread && <button type="button" className="supBellTick"
              disabled={busy || staleSnapshot} aria-label="Đánh dấu đã đọc" title="Đánh dấu đã đọc" onClick={() => void markOne(item)}>
              <Check size={15} aria-hidden="true"/>
            </button>}
          </article>;
        })}
      </div>

      {viewAllHref !== null && <footer className="supBellFoot">
        <a href={viewAllHref ?? workspaceHref(project, 'notifications')} onClick={() => setOpen(false)}>
          Xem tất cả thông báo <ExternalLink size={13} aria-hidden="true"/>
        </a>
      </footer>}
    </section>}
  </div>;
}
