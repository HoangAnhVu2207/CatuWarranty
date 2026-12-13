import {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  ExternalLink,
  List,
  Plane,
  RefreshCw,
  Route,
  Ruler,
  ShieldAlert,
  Sparkles,
  User,
} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Badge} from '@/components/ui/badge';
import {Card, CardContent, CardHeader, CardTitle} from '@/components/ui/card';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
import {Separator} from '@/components/ui/separator';
import {MiniCalendar} from '@/components/ui/mini-calendar';
import {cn} from '@/lib/utils';
import {fields, plans, surveys, schedule, day, weekDate, taskLabel, projectRoot} from '../core/schedule';
type ScheduleEvent = ReturnType<typeof schedule>[number];
import {useResource} from '../core/resource';
import {scrollToTarget} from '../core/scrollToTarget';
import {ApiError, request} from '../core/http';
import {normalRepairs, repairItemHref, repairStatus, supervisorDecision} from '../Repairs/repairs.api';
import {EmptyState, ResourceState} from '../shared/ResourceState/ResourceState';
import {DeadlinePill, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {SurfaceGalleryStrip} from '../shared/SurfaceGalleryStrip/SurfaceGalleryStrip';
import {deadlineMeta, formatDateTime, statusLabel} from '../core/labels';
import {workspaceHref} from '../core/navigation';
import './AgendaInteractive.scss';

type CalendarKind = 'survey' | 'field' | 'plan';
const ALL_KINDS: CalendarKind[] = ['survey', 'field', 'plan'];
type AgendaState = {
  selectedDate: number;
  mode: 'week' | 'list';
  visibleKinds: Record<CalendarKind, boolean>;
  onlyOverdue: boolean;
};

const vnOffset = 7 * 3600000;
const dateLabel = new Intl.DateTimeFormat('vi-VN', {day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC'});
const monthYearLabel = new Intl.DateTimeFormat('vi-VN', {month: 'long', year: 'numeric', timeZone: 'UTC'});

function todayStampVn(): number {
  return Math.floor((Date.now() + vnOffset) / day) * day;
}

function mondayOf(stamp: number): number {
  const d = new Date(stamp);
  const dow = (d.getUTCDay() + 6) % 7;
  return stamp - dow * day;
}

function formatIsoDay(stamp: number): string {
  return new Date(stamp).toISOString().slice(0, 10);
}

function parseIsoDay(raw: string | null): number | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [y, m, d] = raw.split('-').map(Number);
  const stamp = Date.UTC(y, m - 1, d);
  const check = new Date(stamp);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return stamp;
}

function readAgendaQuery(queryString: string, today: number): AgendaState {
  const params = new URLSearchParams(queryString);
  const selectedDate = parseIsoDay(params.get('date')) ?? today;
  const mode: 'week' | 'list' = params.get('mode') === 'list' ? 'list' : 'week';
  const rawKinds = params.get('kinds');
  const visibleKinds: Record<CalendarKind, boolean> = {survey: true, field: true, plan: true};
  if (rawKinds !== null) {
    const enabled = new Set(rawKinds === 'none' ? [] : rawKinds.split(',').filter(Boolean));
    for (const k of ALL_KINDS) visibleKinds[k] = enabled.has(k);
  }
  const onlyOverdue = params.get('overdue') === '1';
  return {selectedDate, mode, visibleKinds, onlyOverdue};
}

function buildAgendaQuery(state: AgendaState, today: number): string {
  const params = new URLSearchParams();
  if (state.selectedDate !== today) params.set('date', formatIsoDay(state.selectedDate));
  if (state.mode !== 'week') params.set('mode', state.mode);
  const enabled = ALL_KINDS.filter(k => state.visibleKinds[k]);
  if (enabled.length !== ALL_KINDS.length) {
    params.set('kinds', enabled.length ? enabled.join(',') : 'none');
  }
  if (state.onlyOverdue) params.set('overdue', '1');
  return params.toString();
}

function eventDayStamp(at: string): number {
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? Math.floor((ms + vnOffset) / day) * day : NaN;
}

/** Chỉ đánh dấu quá hạn theo hạn nộp thực tế (`dueAt`) hoặc trạng thái `OVERDUE`, không suy từ giờ bay đã qua. */
function isOverdueEvent(event: ScheduleEvent): boolean {
  const code = event.status?.toUpperCase() ?? '';
  if (code === 'OVERDUE') return true;
  if (!event.dueAt) return false;
  return deadlineMeta(event.dueAt, event.status)?.tone === 'overdue';
}

function taskStatusView(status?: string): {text: string; tone: 'neutral' | 'ok' | 'wait' | 'issue'} {
  const code = status?.toUpperCase() ?? '';
  if (code === 'SUBMITTED') return {text: 'Đã nộp · Chờ PM', tone: 'wait'};
  if (code === 'COMPLETED' || code === 'CONFIRMED' || code === 'PASSED') return {text: statusLabel(status), tone: 'ok'};
  if (code === 'OVERDUE' || code === 'FAILED' || code === 'REJECTED') return {text: statusLabel(status), tone: 'issue'};
  if (code === 'NEEDS_SUPPLEMENT' || code === 'SUPPLEMENT_REQUIRED' || code === 'PENDING_SUPPLEMENT') {
    return {text: statusLabel(status), tone: 'wait'};
  }
  return {text: statusLabel(status), tone: 'neutral'};
}

function eventVisualTone(event: ScheduleEvent) {
  const code = event.status?.toUpperCase() ?? '';
  const dueMeta = event.dueAt ? deadlineMeta(event.dueAt, event.status) : undefined;
  if (code === 'CANCELLED' || code === 'CANCELED') {
    return {
      pill: 'border-l-stone-400 bg-stone-100/90 text-stone-600 dark:bg-stone-800/70 dark:text-stone-400',
      dot: 'bg-stone-400',
      badge: 'secondary' as const,
      kindName: kindLabel(event.kind),
    };
  }
  if (dueMeta?.tone === 'overdue' || code === 'OVERDUE' || code === 'FAILED' || code === 'REJECTED') {
    return {
      pill: 'border-l-red-600 bg-red-50/95 text-red-900 dark:bg-red-950/55 dark:text-red-200',
      dot: 'bg-red-600',
      badge: 'destructive' as const,
      kindName: kindLabel(event.kind),
    };
  }
  if (dueMeta?.tone === 'done' || code === 'COMPLETED' || code === 'CONFIRMED' || code === 'PASSED') {
    return {
      pill: 'border-l-emerald-600 bg-emerald-50/90 text-emerald-950 dark:bg-emerald-950/50 dark:text-emerald-200',
      dot: 'bg-emerald-600',
      badge: 'success' as const,
      kindName: kindLabel(event.kind),
    };
  }
  if (event.kind === 'field') {
    return {
      pill: 'border-l-amber-600 bg-amber-50/95 text-amber-950 dark:bg-amber-950/50 dark:text-amber-200',
      dot: 'bg-amber-600',
      badge: 'warning' as const,
      kindName: kindLabel(event.kind),
    };
  }
  if (event.kind === 'plan') {
    return {
      pill: 'border-l-teal-600 bg-teal-50/90 text-teal-950 dark:bg-teal-950/45 dark:text-teal-200',
      dot: 'bg-teal-600',
      badge: 'secondary' as const,
      kindName: kindLabel(event.kind),
    };
  }
  return {
    pill: 'border-l-[#c2410c] bg-[#fff3e8] text-[#7c2d12] dark:bg-[#3a2114] dark:text-[#fed7aa]',
    dot: 'bg-primary',
    badge: 'terracotta' as const,
    kindName: kindLabel(event.kind),
  };
}

function kindLabel(kind: string): string {
  if (kind === 'survey') return 'Khảo sát Drone';
  if (kind === 'field') return 'Đo đạc hiện trường';
  return 'Kế hoạch bay';
}

function EventPeekCard({event, projectName, compact}: {event: ScheduleEvent; projectName: string; compact?: boolean}) {
  const tone = eventVisualTone(event);
  const fullTime = formatDateTime(event.at);
  const hhmm = fullTime.split(' ')[1] ?? '';
  const st = event.status ? taskStatusView(event.status) : null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'agendaEventCard group w-full min-w-0 cursor-pointer rounded-lg border border-current/15 border-l-[3px] py-1.5 text-left transition-colors duration-150 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            tone.pill,
            compact ? 'flex flex-wrap items-center justify-between gap-2 px-3 py-2' : 'grid grid-cols-[minmax(0,1fr)] gap-0.5 px-1.5',
          )}
        >
          {compact ? (
            <>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <time className="agendaEventHour" dateTime={event.at}>
                  {hhmm}
                </time>
                <span className="min-w-0 text-sm font-bold [overflow-wrap:anywhere]">{event.label}</span>
                {event.code && (
                  <span className="shrink-0 rounded bg-foreground/8 px-1.5 py-0.5 font-mono text-[11px] font-semibold">
                    #{event.code}
                  </span>
                )}
              </div>
              {st && <span className="text-xs font-semibold [overflow-wrap:anywhere]">{st.text}</span>}
            </>
          ) : (
            <>
              <time className="agendaEventHour" dateTime={event.at}>{hhmm}</time>
              <span className="text-xs font-bold leading-snug [overflow-wrap:anywhere]">{event.label}</span>
              {st && <span className="text-[11px] font-medium [overflow-wrap:anywhere]">{st.text}</span>}
            </>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent aria-modal={false} align="start" className="w-[min(20rem,calc(100vw-2rem))] overflow-hidden p-0">
        <div className="flex items-start gap-3 border-b border-border bg-muted/50 px-4 py-3.5">
          <span className={cn('mt-1.5 h-3 w-3 shrink-0 rounded-full', tone.dot)} aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-muted-foreground">
                {tone.kindName}
              </span>
              {event.code && (
                <Badge variant="outline" className="px-1.5 py-0 font-mono text-[10.5px]">
                  #{event.code}
                </Badge>
              )}
            </div>
            <h4 className="mt-1 text-base font-bold leading-snug text-foreground [overflow-wrap:anywhere]">{event.label}</h4>
            <p className="mt-1 text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">{projectName}</p>
          </div>
        </div>
        <div className="grid gap-3 p-4 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
            <Clock3 className="h-4 w-4 shrink-0 text-primary" />
            <time className="agendaEventHour" dateTime={event.at}>{hhmm}</time>
            <span className="font-medium text-foreground">{fullTime.split(' ')[0]}</span>
            <span>Giờ Việt Nam</span>
          </div>
          {event.dueAt && event.dueAt !== event.at && (
            <div className="flex items-center justify-between gap-2 text-muted-foreground">
              <span>Hạn nộp</span>
              <span className="font-medium tabular-nums text-foreground">{formatDateTime(event.dueAt)}</span>
            </div>
          )}
          {st && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Trạng thái</span>
              <Badge variant={tone.badge}>{st.text}</Badge>
            </div>
          )}
          <Separator />
          <div className="flex items-center justify-end gap-2">
            <Button asChild size="sm" className="w-full">
              <a href={event.href} className="agendaEventDetail">
                Mở hồ sơ chi tiết
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default function Agenda({
  project,
  projectName,
  queryString,
  onQueryChange,
}: {
  project: string;
  projectName: string;
  queryString: string;
  onQueryChange: (query: string) => void;
}) {
  const today = todayStampVn();
  const state = useMemo(() => readAgendaQuery(queryString, today), [queryString, today]);
  const {selectedDate, mode, visibleKinds, onlyOverdue} = state;
  const week = mondayOf(selectedDate);
  const weekEnd = week + 7 * day;

  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const queue = useRef<HTMLHeadingElement>(null);
  const cancelJump = useRef<(() => void) | null>(null);
  useEffect(() => () => { cancelJump.current?.(); }, []);
  const key = project + '/' + refresh;

  const flightPlans = useResource('plans' + key, signal => plans(project, signal));
  const surveyTasks = useResource('surveys' + key, signal => surveys(project, signal));
  const fieldTasks = useResource('field' + key, signal => fields(project, signal));
  const repairs = useResource('pending-repair' + key, signal => normalRepairs(project, signal));
  const route = useResource('route' + key, async signal => {
    try {
      return await request<{status: string}>(projectRoot(project) + '/road-geometry-submission', {signal});
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  });

  const allEvents = useMemo(
    () => schedule(project, flightPlans.data ?? [], surveyTasks.data ?? [], fieldTasks.data ?? []),
    [project, flightPlans.data, surveyTasks.data, fieldTasks.data],
  );

  const scheduleByKind = {plan: flightPlans, survey: surveyTasks, field: fieldTasks};
  const scheduleError = Boolean(flightPlans.error || surveyTasks.error || fieldTasks.error);
  const allScheduleLoaded = Boolean(flightPlans.data && surveyTasks.data && fieldTasks.data) && !scheduleError;
  const scheduleLoading = !allScheduleLoaded && !scheduleError;

  const visibleEvents = useMemo(
    () => allEvents.filter(e => visibleKinds[e.kind] !== false),
    [allEvents, visibleKinds],
  );

  const projectOverdueEvents = useMemo(
    () => allEvents.filter(isOverdueEvent),
    [allEvents],
  );

  const visibleOverdueEvents = useMemo(
    () => visibleEvents.filter(isOverdueEvent),
    [visibleEvents],
  );

  const eventDayStamps = useMemo(() => {
    const set = new Set<number>();
    const source = onlyOverdue ? visibleOverdueEvents : visibleEvents;
    for (const e of source) {
      const stamp = eventDayStamp(e.at);
      if (Number.isFinite(stamp)) set.add(stamp);
    }
    return set;
  }, [onlyOverdue, visibleEvents, visibleOverdueEvents]);

  const days = Array.from({length: 7}, (_, index) => {
    const stamp = week + index * day;
    return {
      stamp,
      rows: visibleEvents.filter(event => eventDayStamp(event.at) === stamp),
    };
  });

  const overdueDays = useMemo(() => {
    const grouped = new Map<number, ScheduleEvent[]>();
    for (const ev of visibleOverdueEvents) {
      const stamp = eventDayStamp(ev.dueAt ?? ev.at);
      if (!Number.isFinite(stamp)) continue;
      const list = grouped.get(stamp) ?? [];
      list.push(ev);
      grouped.set(stamp, list);
    }
    return [...grouped.entries()].sort((a, b) => a[0] - b[0]).map(([stamp, rows]) => ({stamp, rows}));
  }, [visibleOverdueEvents]);

  const eventCount = onlyOverdue
    ? visibleOverdueEvents.length
    : days.reduce((total, entry) => total + entry.rows.length, 0);

  const todayCount = useMemo(
    () => allEvents.filter(e => eventDayStamp(e.at) === today).length,
    [allEvents, today],
  );

  const kindCounts = useMemo(() => {
    const counts: Record<CalendarKind, number> = {survey: 0, field: 0, plan: 0};
    for (const e of allEvents) {
      if (onlyOverdue) {
        if (!isOverdueEvent(e)) continue;
      } else {
        const stamp = eventDayStamp(e.at);
        if (!Number.isFinite(stamp) || stamp < week || stamp >= weekEnd) continue;
      }
      counts[e.kind] += 1;
    }
    return counts;
  }, [allEvents, week, weekEnd, onlyOverdue]);

  const waitingRepairs = repairs.data?.filter(({item}) => supervisorDecision(item.state));
  const waitingRoute = route.data?.status.toUpperCase() === 'SUBMITTED';
  const approvalsError = Boolean(route.error || repairs.error);
  const approvalsReady = route.data !== undefined && Boolean(waitingRepairs) && !approvalsError;
  const approvalsLoading = !approvalsReady && !approvalsError;
  const waitingCount = approvalsReady ? Number(waitingRoute) + waitingRepairs!.length : undefined;

  function update(changes: Partial<AgendaState>) {
    const next: AgendaState = {...state, ...changes};
    onQueryChange(buildAgendaQuery(next, today));
  }

  function toggleKind(kind: CalendarKind) {
    update({visibleKinds: {...visibleKinds, [kind]: !visibleKinds[kind]}});
  }

  function jumpToToday() {
    update({selectedDate: today, onlyOverdue: false});
  }

  function toggleOverdueFocus() {
    update({onlyOverdue: !onlyOverdue});
  }

  const monthHeadingRaw = monthYearLabel.format(selectedDate);
  const monthHeading = monthHeadingRaw.charAt(0).toUpperCase() + monthHeadingRaw.slice(1);

  return (
    <div className="flex flex-col gap-4">
      {/* First-viewport Priority Strip: Việc hôm nay · Quá hạn (dự án) · Cần duyệt */}
      <div className="agendaPriorityStrip" aria-label="Ưu tiên trong ngày">
        <button
          type="button"
          className="agendaPriorityCard"
          aria-pressed={!onlyOverdue && selectedDate === today}
          onClick={jumpToToday}
        >
          <div className="agendaPriorityMeta">
            <span>Việc hôm nay</span>
            <strong>{allScheduleLoaded ? todayCount : '—'}</strong>
            <small>
              {scheduleLoading
                ? 'Đang tải lịch…'
                : scheduleError
                  ? 'Chưa tải được lịch'
                  : todayCount > 0
                    ? `Ngày ${dateLabel.format(today)}`
                    : 'Không có việc hôm nay'}
            </small>
          </div>
          <span className="agendaPriorityIcon" aria-hidden="true">
            <CalendarDays size={18} />
          </span>
        </button>

        <button
          type="button"
          className={cn('agendaPriorityCard', allScheduleLoaded && projectOverdueEvents.length > 0 && 'isIssue')}
          aria-pressed={onlyOverdue}
          onClick={toggleOverdueFocus}
        >
          <div className="agendaPriorityMeta">
            <span>Quá hạn (dự án)</span>
            <strong>{allScheduleLoaded ? projectOverdueEvents.length : '—'}</strong>
            <small>
              {scheduleLoading
                ? 'Đang kiểm tra hạn…'
                : scheduleError
                  ? 'Chưa tải được lịch'
                  : onlyOverdue
                    ? visibleOverdueEvents.length < projectOverdueEvents.length
                      ? `Đang hiện ${visibleOverdueEvents.length}/${projectOverdueEvents.length} mục theo bộ lọc`
                      : 'Đang lọc mục quá hạn'
                    : projectOverdueEvents.length > 0
                      ? 'Bấm để xem mục quá hạn'
                      : 'Không có mục quá hạn'}
            </small>
          </div>
          <span className="agendaPriorityIcon" aria-hidden="true">
            <AlertTriangle size={18} />
          </span>
        </button>

        <button
          type="button"
          className="agendaPriorityCard"
          onClick={() => {
            cancelJump.current = scrollToTarget(queue.current);
          }}
        >
          <div className="agendaPriorityMeta">
            <span>Cần duyệt</span>
            <strong>{approvalsReady ? waitingCount : '—'}</strong>
            <small>
              {approvalsLoading
                ? 'Đang tải hàng đợi…'
                : approvalsError
                  ? 'Chưa tải được hàng đợi'
                  : waitingCount && waitingCount > 0
                    ? 'Hồ sơ chờ Giám sát xử lý'
                    : 'Không có hồ sơ chờ'}
            </small>
          </div>
          <span className="agendaPriorityIcon" aria-hidden="true">
            <ClipboardCheck size={18} />
          </span>
        </button>
      </div>

      {/* Calendar Top Action Bar with Chọn ngày Popover */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-primary-foreground shadow-xs">
              <CalendarDays className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="!text-xl !font-bold !tracking-tight !leading-tight">Lịch giám sát</h1>
              <p className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Clock3 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Giờ Việt Nam
                </span>
                <span aria-hidden="true">·</span>
                <span data-testid="agenda-week-count" className="font-semibold text-foreground">
                  {allScheduleLoaded
                    ? onlyOverdue
                      ? visibleOverdueEvents.length < projectOverdueEvents.length
                        ? `${eventCount}/${projectOverdueEvents.length} mục quá hạn theo bộ lọc`
                        : `${eventCount} mục quá hạn trong dự án`
                      : `${eventCount} hoạt động trong tuần`
                    : scheduleError
                      ? 'Chưa tải được lịch tuần'
                      : 'Đang tải lịch tuần…'}
                </span>
              </p>
            </div>
          </div>

          <Separator orientation="vertical" className="hidden h-8 sm:block" />

          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="outline" size="sm" onClick={jumpToToday}>
              Hôm nay
            </Button>

            <Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" aria-expanded={datePickerOpen} aria-haspopup="dialog">
                  <CalendarRange className="h-4 w-4 text-primary" aria-hidden="true" />
                  Chọn ngày
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-72 p-3" aria-label="Chọn ngày trên lịch tháng">
                <MiniCalendar
                  className="agendaMiniCalendar"
                  activeWeekStart={week}
                  todayStamp={today}
                  selectedDateStamp={selectedDate}
                  eventDayStamps={eventDayStamps}
                  onSelectDate={dayStamp => {
                    update({selectedDate: dayStamp, onlyOverdue: false});
                    setDatePickerOpen(false);
                  }}
                />
              </PopoverContent>
            </Popover>

            <div className="flex items-center">
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => update({selectedDate: selectedDate - 7 * day, onlyOverdue: false})}
                aria-label="Tuần trước"
                title="Tuần trước"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => update({selectedDate: selectedDate + 7 * day, onlyOverdue: false})}
                aria-label="Tuần sau"
                title="Tuần sau"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <div className="ml-1 flex flex-col">
              <span className="text-sm font-bold leading-tight text-foreground">{monthHeading}</span>
              <span
                data-testid="agenda-week"
                aria-live="polite"
                className="text-[11.5px] font-medium tabular-nums text-muted-foreground"
              >
                {dateLabel.format(week)} – {dateLabel.format(week + 6 * day)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View mode switcher */}
          <div
            role="group"
            aria-label="Chế độ xem lịch"
            className="inline-flex items-center rounded-xl border border-border bg-muted p-0.5"
          >
            <button
              type="button"
              aria-pressed={mode === 'week'}
              onClick={() => update({mode: 'week'})}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all',
                mode === 'week'
                  ? 'bg-card text-primary shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Tuần
            </button>
            <button
              type="button"
              aria-pressed={mode === 'list'}
              onClick={() => update({mode: 'list'})}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all',
                mode === 'list'
                  ? 'bg-card text-primary shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <List className="h-3.5 w-3.5" />
              Danh sách
            </button>
          </div>

          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            onClick={() => setRefresh(v => v + 1)}
            aria-label="Tải lại lịch"
            title="Tải lại lịch"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* Inline Calendar Kind Filters (always accessible in first viewport) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2" role="region" aria-label="Bộ lọc loại lịch">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-muted-foreground">
            {onlyOverdue ? 'Loại lịch (quá hạn trong dự án):' : 'Loại lịch (trong tuần):'}
          </span>
          {([
            {key: 'survey', label: 'Khảo sát Drone', color: 'bg-[#c2410c] border-[#c2410c]'},
            {key: 'field', label: 'Đo đạc hiện trường', color: 'bg-amber-600 border-amber-600'},
            {key: 'plan', label: 'Kế hoạch bay', color: 'bg-teal-600 border-teal-600'},
          ] as const).map(item => {
            const active = visibleKinds[item.key];
            const res = scheduleByKind[item.key];
            const countText = res.error ? '—' : res.data ? String(kindCounts[item.key]) : '—';
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => toggleKind(item.key)}
                aria-pressed={active}
                className={cn(
                  'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                  active
                    ? 'border-primary/35 bg-accent/60 text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:bg-muted',
                )}
              >
                <span
                  className={cn(
                    'grid h-3.5 w-3.5 shrink-0 place-items-center rounded border transition-colors',
                    active ? `${item.color} text-white` : 'border-border bg-card',
                  )}
                >
                  {active && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                </span>
                <span>{item.label}</span>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{countText}</span>
              </button>
            );
          })}
        </div>
        {onlyOverdue && (
          <Button variant="outline" size="sm" onClick={() => update({onlyOverdue: false})}>
            Bỏ lọc quá hạn
          </Button>
        )}
      </div>

      {/* Main 2-Column Workspace: Calendar Grid + Cần duyệt Companion Panel */}
      <div className="agendaScheduleGrid grid grid-cols-1 items-start gap-4">
        <Card className="min-w-0 overflow-hidden" aria-label="Lịch giám sát theo tuần">
          {/* Mobile 7-day strip */}
          {!onlyOverdue && mode === 'week' && (
            <ol className="grid grid-cols-7 gap-1 border-b border-border bg-muted/40 p-2 sm:hidden" aria-label="Ngày trong tuần">
              {days.map(({stamp, rows}) => {
                const isToday = stamp === today;
                const isSelected = stamp === selectedDate;
                return (
                  <li
                    key={stamp}
                    aria-current={isToday ? 'date' : undefined}
                    data-selected-date={isSelected ? 'true' : undefined}
                    className={cn(
                      'flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px]',
                      isToday ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
                    )}
                  >
                    <span className="font-semibold">{weekDate(stamp).split(',')[0]}</span>
                    <time
                      dateTime={formatIsoDay(stamp)}
                      className={cn(
                        'grid h-7 w-7 place-items-center rounded-full text-sm font-bold tabular-nums',
                        isToday ? 'bg-primary text-primary-foreground' : isSelected ? 'ring-2 ring-primary text-primary' : 'text-foreground',
                      )}
                    >
                      {new Date(stamp).getUTCDate()}
                    </time>
                    <span
                      className={cn('h-1 w-1 rounded-full', rows.length > 0 ? 'bg-primary' : 'bg-transparent')}
                      aria-hidden="true"
                    />
                  </li>
                );
              })}
            </ol>
          )}

          {onlyOverdue ? (
            <div className="divide-y divide-border">
              {overdueDays.map(({stamp, rows}) => (
                <article
                  key={stamp}
                  className="grid grid-cols-[92px_minmax(0,1fr)] items-start gap-3 p-3.5"
                >
                  <div className="flex flex-col items-center pt-0.5">
                    <span className="text-[11px] font-bold uppercase text-destructive">
                      {weekDate(stamp).split(',')[0]}
                    </span>
                    <time
                      dateTime={formatIsoDay(stamp)}
                      className="mt-0.5 text-xs font-bold tabular-nums text-foreground"
                    >
                      {dateLabel.format(stamp)}
                    </time>
                  </div>
                  <div className="grid gap-2">
                    {rows.map(event => (
                      <EventPeekCard key={event.id} event={event} projectName={projectName} compact />
                    ))}
                  </div>
                </article>
              ))}
            </div>
          ) : mode === 'week' ? (
            <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-7 sm:divide-x sm:divide-y-0">
              {days.map(({stamp, rows}) => {
                const isToday = stamp === today;
                const isSelected = stamp === selectedDate;
                const dayName = weekDate(stamp).split(',')[0];
                const dayNum = new Date(stamp).getUTCDate();
                return (
                  <article
                    key={stamp}
                    aria-current={isToday ? 'date' : undefined}
                    data-selected-date={isSelected ? 'true' : undefined}
                    className={cn(
                      'flex min-w-0 flex-col sm:min-h-[360px]',
                      isToday && 'bg-accent/25',
                      !isToday && isSelected && 'bg-accent/15',
                      rows.length === 0 && 'hidden sm:flex',
                    )}
                  >
                    <div
                      className={cn(
                        'flex items-center justify-between border-b border-border px-3 py-2.5 sm:flex-col sm:justify-center sm:gap-1 sm:px-2 sm:py-3',
                        isToday ? 'bg-accent/55' : isSelected ? 'bg-accent/35' : 'bg-muted/35',
                      )}
                    >
                      <span
                        className={cn(
                          'text-[11px] font-bold uppercase tracking-wider',
                          isToday || isSelected ? 'text-primary' : 'text-muted-foreground',
                        )}
                      >
                        {dayName}
                      </span>
                      <time
                        dateTime={formatIsoDay(stamp)}
                        className={cn(
                          'grid h-9 w-9 place-items-center rounded-full text-base font-bold tabular-nums transition-colors',
                          isToday
                            ? 'bg-primary text-primary-foreground shadow-sm'
                            : isSelected
                              ? 'ring-2 ring-primary bg-card text-primary'
                              : 'text-foreground',
                        )}
                      >
                        {dayNum}
                      </time>
                    </div>
                    <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto p-2 sm:max-h-[460px] sm:px-1.5">
                      {rows.map(event => (
                        <EventPeekCard key={event.id} event={event} projectName={projectName} />
                      ))}
                      {!rows.length && <span className="supSrOnly">Chưa có lịch trong ngày</span>}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="divide-y divide-border">
              {days
                .filter(d => d.rows.length > 0)
                .map(({stamp, rows}) => {
                  const isToday = stamp === today;
                  const isSelected = stamp === selectedDate;
                  return (
                    <article
                      key={stamp}
                      aria-current={isToday ? 'date' : undefined}
                      data-selected-date={isSelected ? 'true' : undefined}
                      className={cn(
                        'grid grid-cols-[76px_minmax(0,1fr)] items-start gap-3 p-3.5',
                        isToday && 'bg-accent/25',
                      )}
                    >
                      <div className="flex flex-col items-center pt-0.5">
                        <span
                          className={cn(
                            'text-[11px] font-bold uppercase',
                            isToday || isSelected ? 'text-primary' : 'text-muted-foreground',
                          )}
                        >
                          {weekDate(stamp).split(',')[0]}
                        </span>
                        <time
                          dateTime={formatIsoDay(stamp)}
                          className={cn(
                            'mt-0.5 grid h-9 w-9 place-items-center rounded-full text-base font-bold tabular-nums',
                            isToday
                              ? 'bg-primary text-primary-foreground'
                              : isSelected
                                ? 'ring-2 ring-primary bg-card text-primary'
                                : 'text-foreground',
                          )}
                        >
                          {new Date(stamp).getUTCDate()}
                        </time>
                      </div>
                      <div className="grid gap-2">
                        {rows.map(event => (
                          <EventPeekCard key={event.id} event={event} projectName={projectName} compact />
                        ))}
                      </div>
                    </article>
                  );
                })}
            </div>
          )}

          {(!allScheduleLoaded || eventCount === 0) && (
            <div className="border-t border-border p-4">
              <ResourceState state={flightPlans} loading="Đang tải kế hoạch bay…" />
              <ResourceState state={surveyTasks} loading="Đang tải lịch khảo sát…" />
              <ResourceState state={fieldTasks} loading="Đang tải lịch hiện trường…" />
              {allScheduleLoaded && eventCount === 0 && (
                <EmptyState
                  title={
                    onlyOverdue
                      ? projectOverdueEvents.length > 0
                        ? 'Không có mục quá hạn khớp bộ lọc.'
                        : 'Không có hoạt động quá hạn trong dự án.'
                      : 'Tuần này chưa có hoạt động.'
                  }
                >
                  {onlyOverdue
                    ? projectOverdueEvents.length > 0
                      ? 'Bật lại loại lịch ở thanh bộ lọc phía trên hoặc bấm Bỏ lọc quá hạn để quay lại lịch tuần.'
                      : 'Bấm Bỏ lọc quá hạn để quay lại lịch tuần.'
                    : 'Bấm Chọn ngày hoặc dùng mũi tên chuyển tuần để xem giai đoạn khác.'}
                </EmptyState>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/30 px-4 py-2.5 text-xs">
            <span className="text-muted-foreground">Bấm vào sự kiện trên lịch để xem nhanh chi tiết &amp; mở hồ sơ.</span>
            <a
              href={workspaceHref(project, 'surveys')}
              className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
            >
              Xem tất cả nhiệm vụ khảo sát
              <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </Card>

        {/* Right Companion Panel: Cần duyệt */}
        <aside className="flex flex-col gap-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle
                  tabIndex={-1}
                  ref={queue}
                  className="flex items-center gap-2 text-[15px]"
                >
                  <ClipboardCheck className="h-4.5 w-4.5 text-primary" aria-hidden="true" />
                  Cần duyệt
                </CardTitle>
                <Badge variant={waitingCount && waitingCount > 0 ? 'default' : 'secondary'}>
                  {approvalsReady ? waitingCount : '—'}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="grid gap-2">
              <ResourceState state={route} loading="Đang tải bản trình tim tuyến…" />
              {waitingRoute && (
                <a
                  href={workspaceHref(project, 'geometry')}
                  className="flex items-center gap-2.5 rounded-xl border border-primary/25 bg-accent/60 p-3 text-foreground no-underline transition-all hover:border-primary/50 hover:bg-accent"
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
                    <Route className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-bold">Bản trình tim tuyến</div>
                    <div className="text-[11.5px] text-muted-foreground">Mở hồ sơ đối chiếu</div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-primary" />
                </a>
              )}

              <ResourceState state={repairs} loading="Đang tải hồ sơ sửa chữa…" />
              {waitingRepairs?.slice(0, 4).map(({item, pack}) => (
                <a
                  key={item.id}
                  href={repairItemHref(project, pack, item.id)}
                  className="flex items-center gap-2.5 rounded-xl border border-border bg-muted/40 p-2.5 text-foreground no-underline transition-all hover:border-primary/40 hover:bg-accent/50"
                >
                  <ClipboardCheck className="h-4 w-4 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold">{repairStatus[item.state]}</div>
                    <div className="font-mono text-[11px] text-muted-foreground">Hạng mục #{item.id.slice(0, 4)}</div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </a>
              ))}
              {waitingRepairs && waitingRepairs.length > 4 && (
                <Button asChild variant="outline" size="sm" className="w-full">
                  <a href={workspaceHref(project, 'repairs')}>
                    Xem tất cả {waitingRepairs.length} hồ sơ chờ
                    <ArrowRight className="h-3.5 w-3.5" />
                  </a>
                </Button>
              )}
              {waitingCount === 0 && (
                <EmptyState title="Chưa có hồ sơ cần duyệt.">
                  Bản trình tim tuyến và hạng mục sửa chữa cần Giám sát viên duyệt sẽ hiện ở đây.
                </EmptyState>
              )}

              <Separator className="my-2" />

              <div className="grid gap-1.5">
                <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Lối tắt điều hành
                </div>
                <a
                  href={workspaceHref(project, 'approvals')}
                  className="flex items-center gap-2.5 rounded-xl p-2 text-foreground no-underline transition-colors hover:bg-accent/60"
                >
                  <ClipboardCheck className="h-4 w-4 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold">Trung tâm Nghiệm thu</div>
                    <div className="text-[11px] text-muted-foreground">Xem hồ sơ chờ duyệt</div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                </a>
                <a
                  href={workspaceHref(project, 'urgent')}
                  className="flex items-center gap-2.5 rounded-xl p-2 text-foreground no-underline transition-colors hover:bg-accent/60"
                >
                  <ShieldAlert className="h-4 w-4 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold">Xử lý cấp bách &amp; An toàn</div>
                    <div className="text-[11px] text-muted-foreground">Sửa chữa cấp bách và nghĩa vụ quá hạn</div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                </a>
                <a
                  href={workspaceHref(project, 'ai')}
                  className="flex items-center gap-2.5 rounded-xl p-2 text-foreground no-underline transition-colors hover:bg-accent/60"
                >
                  <Sparkles className="h-4 w-4 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold">Phân tích &amp; Video AI</div>
                    <div className="text-[11px] text-muted-foreground">Xem lỗi theo thời gian · 180°</div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                </a>
              </div>
            </CardContent>
          </Card>
        </aside>
      </div>

      {/* Latest AI Field Photos */}
      <SurfaceGalleryStrip project={project} max={6} />

      {/* Survey & Field Task Lists */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-[16px]">
                <Plane className="h-4.5 w-4.5 text-primary" aria-hidden="true" />
                Nhiệm vụ khảo sát
              </CardTitle>
              {surveyTasks.data && <Badge variant="terracotta">{surveyTasks.data.length}</Badge>}
            </div>
          </CardHeader>
          <CardContent className="grid gap-2.5">
            <ResourceState state={surveyTasks} loading="Đang tải nhiệm vụ khảo sát…" />
            {surveyTasks.data?.map(task => {
              const st = taskStatusView(task.status);
              return (
                <a
                  data-testid="survey-task"
                  key={task.id}
                  href={workspaceHref(project, 'survey/' + task.id)}
                  className="grid gap-2 rounded-xl border border-border bg-card p-3.5 text-foreground no-underline transition-all hover:-translate-y-[1px] hover:border-primary/40 hover:bg-accent/35 hover:shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm font-semibold">{taskLabel(task)}</strong>
                      <Badge variant="terracotta" className="rounded-md font-mono text-[11px]">
                        Mã #{task.id.slice(0, 4)}
                      </Badge>
                    </div>
                    <StatusPill tone={st.tone}>{st.text}</StatusPill>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <DeadlinePill at={task.dueAt} status={task.status} prefix="Hạn nộp" />
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <User className="h-3.5 w-3.5" aria-hidden="true" />
                      {task.operatorDisplayName || 'Chưa phân công người bay'}
                    </span>
                  </div>
                </a>
              );
            })}
            {surveyTasks.data?.length === 0 && <EmptyState title="Chưa có nhiệm vụ khảo sát." />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-[16px]">
                <Ruler className="h-4.5 w-4.5 text-primary" aria-hidden="true" />
                Nhiệm vụ hiện trường
              </CardTitle>
              {fieldTasks.data && <Badge variant="terracotta">{fieldTasks.data.length}</Badge>}
            </div>
          </CardHeader>
          <CardContent className="grid gap-2.5">
            <ResourceState state={fieldTasks} loading="Đang tải nhiệm vụ hiện trường…" />
            {fieldTasks.data?.map(task => {
              const st = taskStatusView(task.status);
              return (
                <a
                  key={task.id}
                  href={workspaceHref(project, 'field/' + task.id)}
                  className="grid gap-2 rounded-xl border border-border bg-card p-3.5 text-foreground no-underline transition-all hover:-translate-y-[1px] hover:border-primary/40 hover:bg-accent/35 hover:shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm font-semibold">Nhiệm vụ đo đạc</strong>
                      <Badge variant="terracotta" className="rounded-md font-mono text-[11px]">
                        Mã #{task.id.slice(0, 4)}
                      </Badge>
                    </div>
                    <StatusPill tone={st.tone}>{st.text}</StatusPill>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <DeadlinePill at={task.dueAt} status={task.status} prefix="Hạn nộp" />
                  </div>
                </a>
              );
            })}
            {fieldTasks.data?.length === 0 && <EmptyState title="Chưa có nhiệm vụ hiện trường." />}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
