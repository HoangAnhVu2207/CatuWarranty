import {useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Plus,
  RefreshCw,
} from 'lucide-react';
import {Button} from '@/components/arc/button/button';
import {usePreviewConfig} from '../../../core/preview';
import {useResource} from '../../../core/resource';
import {duplicatedPrefixes} from '../../../core/labels';
import {DataTable, type Column} from '../../../shared/DataTable/DataTable';
import {KpiCard, KpiStrip} from '../../../shared/KpiCard/KpiCard';
import {PageHeader} from '../../../shared/PageHeader/PageHeader';
import {DeadlinePill, ReadOnlyBanner, ShortId, StatusPill} from '../../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../../shared/ResourceState/ResourceState';
import {SearchInput} from '../../../shared/SearchInput/SearchInput';
import {FieldTaskCreatePanel} from './FieldTaskActions';
import {FieldTaskCode} from './FieldTaskCode';
import {readFieldInspectionTasks, readProjectWorkPackagePin} from './field.api';
import {
  FIELD_STATUS_OPTIONS,
  TASK_CODE_MAX_LENGTH,
  fieldPurposeLabel,
  fieldScopeBadgeLabel,
  fieldStatusLabel,
  fieldStatusTone,
  isRepairOwnedFieldTask,
  normalizeFieldStatus,
  normalizeTaskCodeSearch,
} from './field.labels';
import type {FieldTaskListItem, FieldTaskStatus} from './field.types';
import './PmFieldListPage.scss';

export interface PmFieldListUrlState {
  status: FieldTaskStatus | '';
  search: string;
  afterId: string;
}

export interface PmFieldListPageProps {
  projectId: string;
  /** Optional verified project display label (falls back to work-package name). */
  projectName?: string;
  /** Controlled query string owned by PmWorkspace host (without or with leading '?'). */
  queryString?: string;
  /** Emits the updated query string (preserving unrelated host params). */
  onQueryChange?: (nextQueryString: string, mode?: 'push' | 'replace') => void;
  /**
   * Optional detail route builder.
   * Intentionally omitted in Task A so no dead detail links are rendered before Task B exists.
   */
  getTaskHref?: (taskId: string, projectId: string) => string;
}

export function parseFieldListQuery(queryString?: string): PmFieldListUrlState {
  const raw = (queryString ?? '').replace(/^\?/, '');
  const params = new URLSearchParams(raw);
  return {
    status: normalizeFieldStatus(params.get('status')),
    search: normalizeTaskCodeSearch(params.get('search')),
    afterId: (params.get('afterId') ?? '').trim(),
  };
}

export function buildFieldListQuery(
  baseQueryString: string | undefined,
  next: PmFieldListUrlState,
): string {
  const raw = (baseQueryString ?? '').replace(/^\?/, '');
  const params = new URLSearchParams(raw);

  const canonicalStatus = normalizeFieldStatus(next.status);
  if (canonicalStatus) params.set('status', canonicalStatus);
  else params.delete('status');

  const normalizedSearch = normalizeTaskCodeSearch(next.search);
  if (normalizedSearch) params.set('search', normalizedSearch);
  else params.delete('search');

  const afterId = next.afterId.trim();
  if (afterId) params.set('afterId', afterId);
  else params.delete('afterId');

  return params.toString();
}

export function PmFieldListPage({
  projectId,
  projectName,
  queryString,
  onQueryChange,
  getTaskHref,
}: PmFieldListPageProps) {
  const {capabilities} = usePreviewConfig();
  const canManageFieldTasks = Boolean(capabilities.manageFieldTasks);
  const [createOpen, setCreateOpen] = useState(false);
  const [createdNotice, setCreatedNotice] = useState('');

  const isControlled = queryString !== undefined;
  const [uncontrolledState, setUncontrolledState] = useState<PmFieldListUrlState>({
    status: '',
    search: '',
    afterId: '',
  });

  const urlState = useMemo(
    () => (isControlled ? parseFieldListQuery(queryString) : uncontrolledState),
    [isControlled, queryString, uncontrolledState],
  );

  const [searchDraft, setSearchDraft] = useState(urlState.search);
  const composingRef = useRef(false);

  useEffect(() => {
    setSearchDraft(urlState.search);
  }, [urlState.search]);

  const commitQueryPatch = (
    patch: Partial<PmFieldListUrlState>,
    mode: 'push' | 'replace' = 'replace',
  ) => {
    const next: PmFieldListUrlState = {
      status: patch.status !== undefined ? normalizeFieldStatus(patch.status) : urlState.status,
      search: patch.search !== undefined ? normalizeTaskCodeSearch(patch.search) : urlState.search,
      afterId: patch.afterId !== undefined ? patch.afterId.trim() : urlState.afterId,
    };
    if (!isControlled) {
      setUncontrolledState(next);
    }
    if (onQueryChange) {
      onQueryChange(buildFieldListQuery(queryString, next), mode);
    }
  };

  // Pin project work-package before issuing any child Field list reads.
  const pinState = useResource(
    projectId.trim() ? `pm-field-pin:${projectId}` : 'pm-field-pin:empty',
    async signal => {
      if (!projectId.trim()) return null;
      return readProjectWorkPackagePin(projectId, signal);
    },
  );

  const pinnedProjectId =
    pinState.data && pinState.data.projectId.toLowerCase() === projectId.toLowerCase()
      ? pinState.data.projectId
      : '';

  const listKey = pinnedProjectId
    ? `pm-field-list:${pinnedProjectId}:${urlState.status}:${urlState.search}:${urlState.afterId}`
    : `pm-field-list:waiting:${projectId}`;

  const listState = useResource(listKey, async signal => {
    if (!pinnedProjectId) return undefined;
    return readFieldInspectionTasks(
      pinnedProjectId,
      {
        status: urlState.status || undefined,
        search: urlState.search || undefined,
        afterId: urlState.afterId || undefined,
      },
      signal,
    );
  });

  const pinSettled = Boolean(!projectId.trim() || pinState.data !== undefined || pinState.error);
  const listLoaded = Boolean(pinnedProjectId && listState.data !== undefined && !listState.error);
  const listLoading = Boolean(pinnedProjectId && listState.data === undefined && !listState.error);
  const routeReady = Boolean(
    !projectId.trim() ||
      pinState.error ||
      (pinSettled && (!pinnedProjectId || listState.data !== undefined || listState.error)),
  );

  const items = listState.data?.items ?? [];
  const nextCursor = listState.data?.nextCursor ?? null;
  const dupIds = useMemo(() => duplicatedPrefixes(items.map(row => row.id)), [items]);

  const pageStats = useMemo(() => {
    let supplementCount = 0;
    let activeOrSubmittedCount = 0;
    let completedCount = 0;
    for (const item of items) {
      const canonical = normalizeFieldStatus(item.status);
      if (canonical === 'SupplementRequired') supplementCount += 1;
      else if (canonical === 'Completed') completedCount += 1;
      else if (
        canonical === 'NewAssigned' ||
        canonical === 'Accepted' ||
        canonical === 'InProgress' ||
        canonical === 'Submitted'
      ) {
        activeOrSubmittedCount += 1;
      }
    }
    return {
      totalOnPage: items.length,
      supplementCount,
      activeOrSubmittedCount,
      completedCount,
    };
  }, [items]);

  const hasActiveFilters = Boolean(urlState.status || urlState.search || urlState.afterId);
  const resolvedProjectName =
    projectName?.trim() ||
    pinState.data?.name?.trim() ||
    pinState.data?.title?.trim() ||
    pinState.data?.code?.trim() ||
    pinState.data?.projectCode?.trim() ||
    '';

  const handleSearchChange = (value: string) => {
    const clamped = value.slice(0, TASK_CODE_MAX_LENGTH);
    setSearchDraft(clamped);
    if (!composingRef.current && clamped === '' && urlState.search !== '') {
      commitQueryPatch({search: '', afterId: ''}, 'replace');
    }
  };

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = normalizeTaskCodeSearch(searchDraft);
    setSearchDraft(normalized);
    if (normalized !== urlState.search || urlState.afterId) {
      commitQueryPatch({search: normalized, afterId: ''}, 'replace');
    }
  };

  const handleStatusChange = (rawStatus: string) => {
    const canonical = normalizeFieldStatus(rawStatus);
    commitQueryPatch({status: canonical, afterId: ''}, 'replace');
  };

  const handleResetFilters = () => {
    setSearchDraft('');
    commitQueryPatch({status: '', search: '', afterId: ''}, 'replace');
  };

  const columns = useMemo<Column<FieldTaskListItem>[]>(() => {
    const base: Column<FieldTaskListItem>[] = [
      {
        key: 'taskCode',
        header: 'Mã nhiệm vụ',
        mobilePrimary: true,
        sortValue: row => row.taskCode || row.id,
        render: row => {
          const fullCode = row.taskCode?.trim() ?? '';
          return (
            <div className="pmFieldCodeCell" data-scroll-anchor={`field-task-${row.id}`}>
              {fullCode ? (
                <FieldTaskCode code={fullCode}/>
              ) : (
                <ShortId value={row.id} label="mã nhiệm vụ hiện trường" disambiguate={dupIds} compact/>
              )}
            </div>
          );
        },
      },
      {
        key: 'purpose',
        header: 'Mục đích',
        sortValue: row => fieldPurposeLabel(row.purpose),
        render: row => {
          const repairOwned = isRepairOwnedFieldTask(row);
          return (
            <div className="pmFieldPurposeCell">
              <span className="pmFieldPurposeTitle">{fieldPurposeLabel(row.purpose)}</span>
              <span className={'pmFieldScopeTag' + (repairOwned ? ' isRepair' : '')}>
                {fieldScopeBadgeLabel(row)}
              </span>
            </div>
          );
        },
      },
      {
        key: 'status',
        header: 'Trạng thái',
        sortValue: row => fieldStatusLabel(row.status),
        render: row => (
          <span className="pmFieldStatusCell">
            <StatusPill tone={fieldStatusTone(row.status)}>
              {fieldStatusLabel(row.status)}
            </StatusPill>
          </span>
        ),
      },
      {
        key: 'dueAt',
        header: 'Hạn nộp',
        sortValue: row => (row.dueAt ? Date.parse(row.dueAt) || 0 : 0),
        render: row => (
          <span className="pmFieldDueCell">
            {row.dueAt ? (
              <DeadlinePill at={row.dueAt} status={row.status}/>
            ) : (
              <span className="pmFieldMuted">Chưa đặt hạn</span>
            )}
          </span>
        ),
      },
      {
        key: 'progress',
        header: 'Phân công & Lượt nộp',
        render: row => (
          <div className="pmFieldProgressCell">
            {row.latestSubmissionId ? (
              <StatusPill tone="ok">Đã có lượt nộp</StatusPill>
            ) : (
              <span className="pmFieldMuted">Chưa nộp</span>
            )}
            {row.assignedToUserId ? (
              <span className="pmFieldAssignee">
                <span>Đã giao</span>
                <ShortId value={row.assignedToUserId} label="mã người phụ trách" compact/>
              </span>
            ) : (
              <span className="pmFieldMuted">Chưa phân công</span>
            )}
          </div>
        ),
      },
    ];

    if (getTaskHref) {
      base.push({
        key: 'actions',
        header: 'Thao tác',
        align: 'right',
        render: row => (
          <a className="secondary" href={getTaskHref(row.id, pinnedProjectId || projectId)}>
            Chi tiết <ArrowRight size={14} aria-hidden="true"/>
          </a>
        ),
      });
    }

    return base;
  }, [dupIds, getTaskHref, pinnedProjectId, projectId]);

  if (!projectId.trim()) {
    return (
      <section className="stack pmFieldList" data-route-ready="true">
        <EmptyState title="Chưa chọn dự án.">
          Hãy chọn một dự án trong phạm vi phụ trách để xem danh sách nhiệm vụ hiện trường.
        </EmptyState>
      </section>
    );
  }

  if (pinState.error || pinState.data === undefined) {
    return (
      <section
        className="stack pmFieldList"
        aria-label="Danh sách nhiệm vụ hiện trường"
        data-route-ready={pinState.error ? 'true' : 'false'}
      >
        <ResourceState
          state={pinState}
          loading="Đang xác minh phạm vi dự án…"
          messages={{
            403: {
              title: 'Dự án nằm ngoài phạm vi quản lý của bạn',
              description: 'Bạn không có quyền truy cập danh sách hiện trường của dự án này.',
            },
            404: {
              title: 'Không tìm thấy dự án',
              description: 'Dự án không tồn tại hoặc không thuộc phạm vi quản lý hiện tại của bạn.',
            },
          }}
        />
      </section>
    );
  }

  return (
    <section
      className="stack pmFieldList"
      aria-label="Danh sách nhiệm vụ hiện trường"
      data-route-ready={routeReady ? 'true' : 'false'}
    >
      <PageHeader
        title="Hiện trường"
        subtitle={
          resolvedProjectName ? (
            <span className="pmFieldProjectName">{resolvedProjectName}</span>
          ) : (
            'Theo dõi nhiệm vụ đo đạc và hiện trường thuộc dự án đang chọn.'
          )
        }
        actions={
          <>
            {canManageFieldTasks && (
              <button
                type="button"
                className="primary pmFieldCreateBtn"
                aria-expanded={createOpen}
                onClick={() => {
                  setCreatedNotice('');
                  setCreateOpen(open => !open);
                }}
              >
                <Plus size={14} aria-hidden="true"/>
                <span>{createOpen ? 'Đóng biểu mẫu' : 'Tạo nhiệm vụ mới'}</span>
              </button>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="pmFieldRefreshBtn"
              onClick={listState.retry}
              disabled={listLoading}
            >
              <RefreshCw size={14} aria-hidden="true"/> Tải lại
            </Button>
          </>
        }
      />

      {!canManageFieldTasks && (
        <ReadOnlyBanner note="Phiên này chỉ có quyền xem danh sách nhiệm vụ hiện trường." />
      )}

      {createdNotice && (
        <p className="pmFieldActionStatus" role="status">
          <CheckCircle2 size={15} aria-hidden="true"/>
          <span>{createdNotice}</span>
        </p>
      )}

      {createOpen && canManageFieldTasks && pinnedProjectId && (
        <FieldTaskCreatePanel
          projectId={pinnedProjectId}
          onCreated={() => {
            setCreateOpen(false);
            setCreatedNotice('Đã tạo nhiệm vụ đo đạc hiện trường mới.');
            listState.retry();
          }}
          onClose={() => setCreateOpen(false)}
        />
      )}

      <KpiStrip>
        <KpiCard
          label="Nhiệm vụ trên trang"
          value={
            listState.error ? (
              <span className="pmFieldKpiText">Chưa tải được</span>
            ) : listLoaded ? (
              <span className="pmFieldKpiNum">{pageStats.totalOnPage.toLocaleString('vi-VN')}</span>
            ) : (
              <span className="pmFieldKpiText">—</span>
            )
          }
          hint={
            listState.error
              ? 'Không đồng bộ được danh sách'
              : listLoaded
                ? nextCursor
                  ? 'Tổng mục trang hiện tại · còn trang sau'
                  : 'Tổng mục trên trang hiện tại'
                : 'Đang đồng bộ…'
          }
          tone={listState.error ? 'issue' : 'default'}
          icon={<ClipboardList size={18}/>}
        />
        <KpiCard
          label="Chờ bổ sung"
          value={
            listState.error ? (
              <span className="pmFieldKpiText">Chưa tải được</span>
            ) : listLoaded ? (
              <span className="pmFieldKpiNum">{pageStats.supplementCount.toLocaleString('vi-VN')}</span>
            ) : (
              <span className="pmFieldKpiText">—</span>
            )
          }
          hint={listState.error ? 'Không đồng bộ được dữ liệu' : 'Cần đội hiện trường bổ sung'}
          tone={listState.error || (listLoaded && pageStats.supplementCount > 0) ? 'issue' : 'default'}
          icon={<AlertCircle size={18}/>}
        />
        <KpiCard
          label="Đang xử lý / Đã nộp"
          value={
            listState.error ? (
              <span className="pmFieldKpiText">Chưa tải được</span>
            ) : listLoaded ? (
              <span className="pmFieldKpiNum">{pageStats.activeOrSubmittedCount.toLocaleString('vi-VN')}</span>
            ) : (
              <span className="pmFieldKpiText">—</span>
            )
          }
          hint={listState.error ? 'Không đồng bộ được dữ liệu' : 'Mới giao, tiếp nhận, đang làm, đã nộp'}
          tone={listState.error ? 'issue' : listLoaded && pageStats.activeOrSubmittedCount > 0 ? 'wait' : 'default'}
          icon={<Clock3 size={18}/>}
        />
        <KpiCard
          label="Đã hoàn tất"
          value={
            listState.error ? (
              <span className="pmFieldKpiText">Chưa tải được</span>
            ) : listLoaded ? (
              <span className="pmFieldKpiNum">{pageStats.completedCount.toLocaleString('vi-VN')}</span>
            ) : (
              <span className="pmFieldKpiText">—</span>
            )
          }
          hint={listState.error ? 'Không đồng bộ được dữ liệu' : 'Nhiệm vụ hoàn tất trên trang'}
          tone={listState.error ? 'issue' : listLoaded && pageStats.completedCount > 0 ? 'ok' : 'default'}
          icon={<CheckCircle2 size={18}/>}
        />
      </KpiStrip>

      <div className="pmFieldToolbar">
        <div className="pmFieldControls">
          <form className="pmFieldSearchForm" onSubmit={handleSearchSubmit} role="search">
            <SearchInput
              value={searchDraft}
              onChange={handleSearchChange}
              placeholder="Tìm theo mã nhiệm vụ…"
              ariaLabel="Tìm theo mã nhiệm vụ"
              onCompositionStart={() => {
                composingRef.current = true;
              }}
              onCompositionEnd={() => {
                composingRef.current = false;
              }}
            />
            <button type="submit" className="pmFieldSearchSubmit">
              Tìm
            </button>
          </form>

          <label className="pmFieldSelect inlineControl">
            <span>Trạng thái</span>
            <select
              aria-label="Lọc theo trạng thái nhiệm vụ hiện trường"
              value={urlState.status}
              onChange={event => handleStatusChange(event.target.value)}
            >
              {FIELD_STATUS_OPTIONS.map(option => (
                <option key={option.value || 'all'} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          {hasActiveFilters && (
            <button
              type="button"
              className="secondary pmFieldResetBtn"
              onClick={handleResetFilters}
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      </div>

      <div className="pmFieldPanel">
        {(listState.error || listLoading) && (
          <ResourceState state={listState} loading="Đang tải danh sách nhiệm vụ hiện trường…"/>
        )}

        {listLoaded && items.length === 0 && (
          <EmptyState
            title={
              hasActiveFilters
                ? 'Không có nhiệm vụ hiện trường nào khớp bộ lọc hiện tại.'
                : 'Chưa có nhiệm vụ hiện trường nào trong dự án này.'
            }
          >
            {hasActiveFilters ? (
              <Button type="button" variant="secondary" size="sm" onClick={handleResetFilters}>
                Xóa bộ lọc
              </Button>
            ) : (
              'Các nhiệm vụ đo đạc và hiện trường thuộc dự án sẽ hiển thị tại đây khi được tạo.'
            )}
          </EmptyState>
        )}

        {listLoaded && items.length > 0 && (
          <>
            <DataTable
              rows={items}
              rowKey={row => row.id}
              columns={columns}
              ariaLabel="Danh sách nhiệm vụ hiện trường"
            />
            {(urlState.afterId || nextCursor) && (
              <div className="pmFieldPager">
                <span className="pmFieldPagerMeta">
                  Đang hiển thị {items.length.toLocaleString('vi-VN')} nhiệm vụ trên trang hiện tại
                  {nextCursor ? ' · còn trang tiếp theo' : ' · đã đến cuối danh sách'}
                </span>
                <div className="pmFieldPagerActions">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!urlState.afterId}
                    onClick={() => commitQueryPatch({afterId: ''}, 'push')}
                  >
                    Về trang đầu
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!nextCursor}
                    onClick={() => {
                      if (nextCursor) commitQueryPatch({afterId: nextCursor}, 'push');
                    }}
                  >
                    Trang tiếp theo
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
