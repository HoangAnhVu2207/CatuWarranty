import {useEffect} from 'react';
import {ArrowLeft} from 'lucide-react';
import {formatDateTime} from '../../core/labels';
import {useResource} from '../../core/resource';
import {PageHeader} from '../../shared/PageHeader/PageHeader';
import {LoadingState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {loadNotificationTarget} from './pmNotifications.api';

const unavailable = {title: 'Không mở được thông báo', description: 'Thông báo đã hết hiệu lực hoặc nằm ngoài quyền truy cập hiện tại.'};

export function PmNotificationSource({id, onNavigate, backHref}: {
  id: string;
  onNavigate: (href: string) => void;
  backHref: string;
}) {
  const state = useResource('pm-notification/' + id, signal => loadNotificationTarget(id, signal));
  const target = state.data;
  const href = target && 'href' in target ? target.href : undefined;
  const targetLabel = target && 'href' in target ? target.label : 'Đang mở hồ sơ nguồn…';
  const notice = target && 'notice' in target ? target.notice : undefined;

  useEffect(() => {
    if (href) onNavigate(href);
  }, [href, onNavigate]);

  return <div className="stack">
    <a className="supBack" href={backHref}><ArrowLeft size={16} aria-hidden="true"/> Quay về công việc</a>
    <PageHeader title={notice?.title || 'Thông báo'}/>
    <ResourceState state={state} loading="Đang mở thông báo…" messages={{403: unavailable, 404: unavailable}}/>
    {href && <LoadingState label={targetLabel}/>}
    {notice && <article className="card">
      {notice.occurredAt && <time dateTime={notice.occurredAt}>{formatDateTime(notice.occurredAt)}</time>}
      {notice.message && <p>{notice.message}</p>}
    </article>}
  </div>;
}
