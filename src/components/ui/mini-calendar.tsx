import {useEffect, useMemo, useState} from 'react';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import {cn} from '@/lib/utils';

const DAY_MS = 86_400_000;
const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function utcDayStamp(year: number, month: number, date: number): number {
  return Date.UTC(year, month, date);
}

function mondayOfStamp(stamp: number): number {
  const d = new Date(stamp);
  const dow = (d.getUTCDay() + 6) % 7;
  return stamp - dow * DAY_MS;
}

const monthTitle = new Intl.DateTimeFormat('vi-VN', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

export interface MiniCalendarProps {
  /** UTC midnight stamp of the currently active week's Monday */
  activeWeekStart: number;
  /** UTC midnight stamp of today (VN time) */
  todayStamp: number;
  /** Optional UTC midnight stamp of the explicitly selected date */
  selectedDateStamp?: number;
  /** Set of UTC midnight stamps that have scheduled events */
  eventDayStamps: Set<number>;
  /** Called with the Monday UTC stamp of the week containing the clicked day */
  onSelectWeek?: (mondayStamp: number) => void;
  /** Called with both exact day stamp and its Monday UTC stamp */
  onSelectDate?: (dayStamp: number, mondayStamp: number) => void;
  className?: string;
}

export function MiniCalendar({
  activeWeekStart,
  todayStamp,
  selectedDateStamp,
  eventDayStamps,
  onSelectWeek,
  onSelectDate,
  className,
}: MiniCalendarProps) {
  const anchorStamp = selectedDateStamp ?? activeWeekStart + 3 * DAY_MS;
  const [view, setView] = useState(() => {
    const d = new Date(anchorStamp);
    return {year: d.getUTCFullYear(), month: d.getUTCMonth()};
  });

  useEffect(() => {
    const d = new Date(anchorStamp);
    setView({year: d.getUTCFullYear(), month: d.getUTCMonth()});
  }, [anchorStamp]);

  const cells = useMemo(() => {
    const first = utcDayStamp(view.year, view.month, 1);
    const gridStart = mondayOfStamp(first);
    return Array.from({length: 42}, (_, idx) => {
      const stamp = gridStart + idx * DAY_MS;
      const d = new Date(stamp);
      return {
        stamp,
        day: d.getUTCDate(),
        inMonth: d.getUTCMonth() === view.month,
        isToday: stamp === todayStamp,
        isSelected: selectedDateStamp !== undefined && stamp === selectedDateStamp,
        inActiveWeek: stamp >= activeWeekStart && stamp < activeWeekStart + 7 * DAY_MS,
        isWeekStart: stamp === activeWeekStart,
        isWeekEnd: stamp === activeWeekStart + 6 * DAY_MS,
        hasEvents: eventDayStamps.has(stamp),
      };
    });
  }, [view.year, view.month, todayStamp, selectedDateStamp, activeWeekStart, eventDayStamps]);

  function shiftMonth(delta: number) {
    setView(prev => {
      const next = new Date(Date.UTC(prev.year, prev.month + delta, 1));
      return {year: next.getUTCFullYear(), month: next.getUTCMonth()};
    });
  }

  const label = monthTitle.format(Date.UTC(view.year, view.month, 1));
  const titleText = label.charAt(0).toUpperCase() + label.slice(1);

  return (
    <div className={cn('select-none', className)}>
      <div className="mb-2.5 flex items-center justify-between px-1">
        <span className="text-sm font-bold tracking-tight text-foreground">{titleText}</span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label="Tháng trước"
            className="grid h-7 w-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label="Tháng sau"
            className="grid h-7 w-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 text-center">
        {WEEKDAYS.map(w => (
          <div key={w} className="pb-1.5 text-[11px] font-semibold text-muted-foreground">
            {w}
          </div>
        ))}
        {cells.map(cell => (
          <button
            key={cell.stamp}
            type="button"
            aria-pressed={cell.isSelected}
            data-selected={cell.isSelected ? 'true' : undefined}
            onClick={() => {
              const mon = mondayOfStamp(cell.stamp);
              onSelectDate?.(cell.stamp, mon);
              onSelectWeek?.(mon);
            }}
            className={cn(
              'relative mx-auto flex h-8 w-full flex-col items-center justify-center text-xs tabular-nums transition-colors',
              cell.inActiveWeek && 'bg-accent/80',
              cell.isWeekStart && 'rounded-l-full',
              cell.isWeekEnd && 'rounded-r-full',
              !cell.inActiveWeek && 'rounded-full hover:bg-muted',
              cell.inMonth ? 'font-medium text-foreground' : 'text-muted-foreground/50',
            )}
          >
            <span
              className={cn(
                'grid h-6 w-6 place-items-center rounded-full transition-colors',
                cell.isToday && 'bg-primary font-bold text-primary-foreground shadow-xs',
                cell.isSelected && !cell.isToday && 'ring-2 ring-primary bg-card font-bold text-primary',
              )}
            >
              {cell.day}
            </span>
            {cell.hasEvents && (
              <span
                aria-hidden="true"
                className={cn(
                  'absolute bottom-0.5 h-1 w-1 rounded-full',
                  cell.isToday ? 'bg-primary-foreground' : 'bg-primary',
                )}
              />
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
