import {useEffect, useMemo, useRef, useState} from 'react';
import {
  Activity, BrainCircuit, CalendarDays, ChartNoAxesColumn, ClipboardCheck, Film, FolderOpen,
  Gauge, LayoutDashboard, MessageSquare, Plane, Route, Search, ShieldAlert, ShieldCheck,
  SlidersHorizontal, UserCircle, Users, WifiOff, Workflow,
} from 'lucide-react';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
import Tooltip from '@/components/arc/tooltip/tooltip';
import {workspaceHref} from '../../core/navigation';

const QUICK_ROUTES = [
  {key: 'dashboard', label: 'Tổng quan đa dự án', group: 'Điều hành', icon: LayoutDashboard},
  {key: '', label: 'Lịch giám sát', group: 'Điều hành', icon: CalendarDays},
  {key: 'approvals', label: 'Trung tâm Nghiệm thu', group: 'Điều hành', icon: ShieldCheck},
  {key: 'urgent', label: 'Xử lý cấp bách & An toàn', group: 'Điều hành', icon: ShieldAlert},
  {key: 'cases', label: 'Tiếp nhận phản ánh', group: 'Điều hành', icon: MessageSquare},
  {key: 'geometry', label: 'Tuyến & Phạm vi bảo hành', group: 'Bản đồ & Hiện trường', icon: Route},
  {key: 'surveys', label: 'Nhiệm vụ khảo sát', group: 'Bản đồ & Hiện trường', icon: Plane},
  {key: 'repairs', label: 'Hồ sơ sửa chữa', group: 'Bản đồ & Hiện trường', icon: ClipboardCheck},
  {key: 'ai', label: 'Phân tích & Video AI', group: 'Trí tuệ nhân tạo', icon: Film},
  {key: 'ai-models', label: 'Kiểm định mô hình AI', group: 'Trí tuệ nhân tạo', icon: Gauge},
  {key: 'project', label: 'Hồ sơ dự án', group: 'Dự án & Nguồn lực', icon: FolderOpen},
  {key: 'lifecycle', label: 'Vòng đời & Đóng dự án', group: 'Dự án & Nguồn lực', icon: Workflow},
  {key: 'offline', label: 'Điều phối ngoại tuyến', group: 'Dự án & Nguồn lực', icon: WifiOff},
  {key: 'personnel', label: 'Nhân sự', group: 'Dự án & Nguồn lực', icon: Users},
  {key: 'drones', label: 'Thiết bị bay', group: 'Dự án & Nguồn lực', icon: BrainCircuit},
  {key: 'reports', label: 'Báo cáo & Xuất hồ sơ', group: 'Báo cáo & Kiểm toán', icon: ChartNoAxesColumn},
  {key: 'activity', label: 'Nhật ký hoạt động', group: 'Báo cáo & Kiểm toán', icon: Activity},
  {key: 'system', label: 'Quản trị & Phong tỏa', group: 'Báo cáo & Kiểm toán', icon: SlidersHorizontal},
  {key: 'profile', label: 'Hồ sơ cá nhân', group: 'Tài khoản', icon: UserCircle},
] as const;

export function QuickJump({project}: {project: string}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeReasonRef = useRef<'keyboard' | 'outside' | 'navigate' | 'same-route' | null>(null);

  const openRef = useRef(open);
  openRef.current = open;

  function focusCurrentHeadingOrTrigger() {
    const heading = document.querySelector<HTMLElement>('main h1');
    if (heading) {
      if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
      heading.focus({preventScroll: true});
    } else {
      triggerRef.current?.focus({preventScroll: true});
    }
  }

  function closeWithReason(reason: 'keyboard' | 'outside' | 'navigate' | 'same-route') {
    closeReasonRef.current = reason;
    setOpen(false);
    if (reason === 'keyboard') {
      queueMicrotask(() => {
        if (closeReasonRef.current === 'keyboard') {
          triggerRef.current?.focus({preventScroll: true});
          closeReasonRef.current = null;
        }
      });
    } else if (reason === 'same-route') {
      queueMicrotask(() => {
        if (closeReasonRef.current === 'same-route') {
          focusCurrentHeadingOrTrigger();
          closeReasonRef.current = null;
        }
      });
    }
  }

  function handleOpenChange(next: boolean) {
    if (next) {
      closeReasonRef.current = null;
      setOpen(true);
      return;
    }
    if (!closeReasonRef.current) {
      closeReasonRef.current = 'outside';
    }
    setOpen(false);
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (openRef.current) {
          closeWithReason('keyboard');
        } else {
          handleOpenChange(true);
        }
      } else if (e.key === 'Escape' && openRef.current) {
        e.preventDefault();
        closeWithReason('keyboard');
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  useEffect(() => {
    if (!open) {
      setQuery('');
    }
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return QUICK_ROUTES;
    return QUICK_ROUTES.filter(
      r => r.label.toLowerCase().includes(q) || r.group.toLowerCase().includes(q),
    );
  }, [query]);

  function navigateTo(key: string) {
    const targetHash = key === 'profile' ? '#/profile' : workspaceHref(project, key);
    const currentPath = location.hash.split('?')[0];
    if (currentPath === targetHash) {
      closeWithReason('same-route');
      return;
    }
    closeWithReason('navigate');
    location.hash = targetHash;
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <Tooltip content="Tìm nhanh (Ctrl+K)">
        <PopoverTrigger asChild>
          <button
            ref={triggerRef}
            type="button"
            className="supIconButton"
            aria-label="Tìm nhanh (Ctrl+K)"
            aria-expanded={open}
            aria-haspopup="dialog"
          >
            <Search size={18} aria-hidden="true" />
          </button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        align="end"
        className="w-[min(420px,calc(100vw-24px))] p-0 overflow-hidden"
        aria-label="Tìm nhanh màn hình"
        onOpenAutoFocus={e => {
          e.preventDefault();
          inputRef.current?.focus({preventScroll: true});
        }}
        onCloseAutoFocus={e => {
          e.preventDefault();
          const reason = closeReasonRef.current;
          closeReasonRef.current = null;
          if (reason === 'keyboard') {
            triggerRef.current?.focus({preventScroll: true});
          } else if (reason === 'same-route') {
            focusCurrentHeadingOrTrigger();
          }
        }}
        onPointerDownOutside={() => {
          closeReasonRef.current = 'outside';
        }}
        onFocusOutside={e => {
          const target = e.target as HTMLElement | null;
          if (target && (target.matches('h1, main') || target.getAttribute('tabindex') === '-1')) {
            e.preventDefault();
            inputRef.current?.focus({preventScroll: true});
            return;
          }
          closeReasonRef.current = 'outside';
        }}
      >
        <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-3.5 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && items[0]) {
                e.preventDefault();
                navigateTo(items[0].key);
              }
            }}
            placeholder="Tìm nhanh màn hình…"
            aria-label="Từ khóa tìm nhanh màn hình"
            className="w-full border-0 bg-transparent text-[0.9375rem] leading-[1.35] text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <kbd className="shrink-0 rounded border border-border bg-card px-1.5 py-0.5 font-mono text-xs leading-[1.3] font-semibold text-muted-foreground">
            Ctrl K
          </kbd>
        </div>
        <div className="max-h-72 overflow-y-auto p-1.5">
          {items.length ? (
            items.map(item => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key || 'agenda'}
                  type="button"
                  onClick={() => navigateTo(item.key)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm leading-[1.35] font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="shrink-0 text-xs leading-[1.3] text-muted-foreground">{item.group}</span>
                </button>
              );
            })
          ) : (
            <p className="py-6 text-center text-sm leading-[1.45] text-muted-foreground">Không tìm thấy màn hình phù hợp.</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
