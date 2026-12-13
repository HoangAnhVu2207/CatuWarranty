import {ArrowLeft, Inbox, RefreshCw} from 'lucide-react';
import type {ReactNode} from 'react';
import {EmptyState as ArcEmptyState} from '@/components/arc/empty-state/empty-state';
import {Alert} from '@/components/arc/alert/alert';
import {Button} from '@/components/arc/button/button';
import {Skeleton} from '@/components/arc/skeleton/skeleton';
import type {Resource} from '../../core/resource';
import './ResourceState.scss';

export function EmptyState({title, children}: {title: string; children?: ReactNode}) {
  return <div className="resourceStateWrap">
    <ArcEmptyState
      title={title}
      description={typeof children === 'string' ? children : ''}
      icon={<Inbox size={20} aria-hidden="true"/>}
      action={children && typeof children !== 'string' ? <div className="resourceHelp">{children}</div> : undefined}
    />
  </div>;
}

export function LoadingState({label = 'Đang tải dữ liệu…'}: {label?: string}) {
  return <div className="resourceState resourceLoading">
    <Skeleton label={label} lines={2}/>
    <span className="resourceLoadingLabel" aria-hidden="true">{label}</span>
  </div>;
}

export type ResourceErrorMessages = Partial<Record<403 | 404 | 500, {title: string; description: string}>>;

export function ResourceState({state, loading, backHref, backLabel, messages}: {
  state: Resource<unknown>; loading?: string; backHref?: string; backLabel?: string; messages?: ResourceErrorMessages;
}) {
  if (state.error) {
    const restricted = state.statusCode === 401 || state.statusCode === 403 || state.statusCode === 404;
    const custom = state.statusCode === 403 ? messages?.[403]
      : state.statusCode === 404 ? messages?.[404]
      : (!restricted ? messages?.[500] : undefined);
    const title = custom?.title ?? (state.statusCode === 401 ? 'Phiên đăng nhập đã hết hạn'
      : state.statusCode === 403 ? 'Bạn chưa được cấp quyền xem hồ sơ này'
      : state.statusCode === 404 ? 'Không tìm thấy hồ sơ' : 'Chưa tải được dữ liệu');
    const friendly = custom?.description ?? (state.statusCode === 401 ? 'Tải lại trang để khôi phục phiên hoặc đăng nhập lại.'
      : state.statusCode === 403 ? 'Hồ sơ này nằm ngoài phạm vi dự án hoặc vai trò hiện tại của bạn.'
      : state.statusCode === 404 ? 'Hồ sơ không tồn tại hoặc đã bị chuyển khỏi dự án đang chọn.'
      : 'Không đọc được dữ liệu từ máy chủ. Vui lòng thử tải lại.');
    const isRawTech = Boolean(
      state.error &&
      /(Failed to fetch|NetworkError|TypeError|SyntaxError|AbortError|ECONN|HTTP\s+\d{3}|\b[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\b|\b[a-z]+_[a-z0-9_]+\b|^\s*[\[{])/i.test(state.error),
    );
    const message = custom?.description ?? (!isRawTech && state.error ? state.error : friendly);
    return <Alert tone="danger" title={title} className="resourceErrorAlert">
      <div className="resourceErrorBody">
        <div className="resourceHelp">{message}</div>
        <div className="resourceActions">
          {backHref && <a className="secondary" href={backHref}><ArrowLeft size={15} aria-hidden="true"/>{backLabel || 'Quay về danh sách'}</a>}
          {!restricted && <Button type="button" variant="secondary" size="sm" className="resourceRetry" onClick={state.retry}>
            <RefreshCw size={14} aria-hidden="true"/> Thử tải lại
          </Button>}
        </div>
      </div>
    </Alert>;
  }
  return state.data === undefined ? <LoadingState label={loading}/> : null;
}
