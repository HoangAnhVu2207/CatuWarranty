import {useEffect, useRef, useState, type RefObject} from 'react';
import {useGSAP} from '@gsap/react';
import {gsap} from 'gsap';
import {
  Activity, Bell, BrainCircuit, CalendarDays, ChartNoAxesColumn, ChevronDown, ChevronRight, ClipboardCheck,
  Film, FolderOpen, Gauge, LayoutDashboard, MessageSquare, PanelLeftClose, PanelLeftOpen, Plane, Plus,
  Route, ShieldAlert, ShieldCheck, SlidersHorizontal, Users, WifiOff, Workflow, X,
} from 'lucide-react';
import {workspaceHref} from '../../core/navigation';
import Tooltip from '@/components/arc/tooltip/tooltip';
import {Button} from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {cn} from '@/lib/utils';
import './SupervisorNav.scss';

const navigation = [
  {title: 'Điều hành & Phê duyệt', icon: ShieldCheck, items: [
    ['dashboard', 'Tổng quan đa dự án', LayoutDashboard],
    ['', 'Lịch giám sát', CalendarDays],
    ['approvals', 'Trung tâm Nghiệm thu', ShieldCheck],
    ['urgent', 'Xử lý cấp bách & An toàn', ShieldAlert],
    ['cases', 'Tiếp nhận phản ánh', MessageSquare],
  ]},
  {title: 'Bản đồ & Hiện trường', icon: Route, items: [
    ['geometry', 'Tuyến & Phạm vi bảo hành', Route],
    ['surveys', 'Nhiệm vụ khảo sát', Plane],
    ['repairs', 'Hồ sơ sửa chữa', ClipboardCheck],
  ]},
  {title: 'Trí tuệ nhân tạo (AI)', icon: BrainCircuit, items: [
    ['ai', 'Phân tích & Video AI', Film],
    ['ai-models', 'Kiểm tra Models AI', Gauge],
  ]},
  {title: 'Dự án & Nguồn lực', icon: FolderOpen, items: [
    ['project', 'Hồ sơ dự án', FolderOpen],
    ['lifecycle', 'Vòng đời & Đóng dự án', Workflow],
    ['offline', 'Điều phối ngoại tuyến', WifiOff],
    ['personnel', 'Nhân sự', Users],
    ['drones', 'Thiết bị bay', Plane],
  ]},
  {title: 'Báo cáo & Kiểm toán', icon: ChartNoAxesColumn, items: [
    ['reports', 'Báo cáo & Xuất hồ sơ', ChartNoAxesColumn],
    ['activity', 'Nhật ký hoạt động', Activity],
    ['system', 'Quản trị & Phong tỏa', SlidersHorizontal],
  ]},
] as const;

function QuickActionFab({project, compact, onSelect}: {project: string; compact: boolean; onSelect?: () => void}) {
  const trigger = (
    <Button
      variant="fab"
      size={compact ? 'icon' : 'fab'}
      className={cn(
        'w-full justify-start gap-2.5 border-border/90 bg-card text-foreground shadow-sm hover:border-primary/40 hover:bg-accent/60',
        compact && 'mx-auto h-11 w-11 justify-center rounded-2xl p-0',
      )}
      aria-label="Hành động nhanh"
    >
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-xs">
        <Plus className="h-4 w-4" aria-hidden="true" />
      </span>
      {!compact && <span className="flex-1 text-left text-[0.9375rem] leading-[1.35] font-semibold">Thao tác nhanh</span>}
      {!compact && <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
    </Button>
  );

  return (
    <div className="px-0.5">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent align="start" side={compact ? 'right' : 'bottom'} className="w-60">
          <DropdownMenuLabel>Điều hướng nhanh</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => { location.hash = workspaceHref(project, ''); onSelect?.(); }}>
            <CalendarDays className="h-4 w-4 text-primary" />
            <span>Mở Lịch giám sát</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { location.hash = workspaceHref(project, 'approvals'); onSelect?.(); }}>
            <ShieldCheck className="h-4 w-4 text-primary" />
            <span>Trung tâm Nghiệm thu</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { location.hash = workspaceHref(project, 'cases'); onSelect?.(); }}>
            <MessageSquare className="h-4 w-4 text-primary" />
            <span>Tiếp nhận phản ánh</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { location.hash = workspaceHref(project, 'geometry'); onSelect?.(); }}>
            <Route className="h-4 w-4 text-primary" />
            <span>Tuyến &amp; Bản đồ 180°</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function NavGroups({project, section, compact = false, onSelect, prefix}: {
  project: string; section: string; compact?: boolean; onSelect?: () => void; prefix: string;
}) {
  const currentIndex = navigation.findIndex(group => group.items.some(([key]) => key === section));
  const activeGroup = Math.max(currentIndex, 0);
  const [expanded, setExpanded] = useState<number | null>(activeGroup);
  const [flyout, setFlyout] = useState<number | null>(null);
  const [previousGroup, setPreviousGroup] = useState(activeGroup);
  const navRef = useRef<HTMLElement>(null);

  if (previousGroup !== activeGroup) {
    setPreviousGroup(activeGroup);
    setExpanded(activeGroup);
  }

  useEffect(() => {
    if (!compact || flyout === null) return;
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !navRef.current?.contains(e.target)) setFlyout(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFlyout(null); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [compact, flyout]);

  return (
    <nav ref={navRef} className="supNavGroups" aria-label="Điều hướng Supervisor">
      {navigation.map(({title, icon: Icon, items}, index) => {
        const groupId = prefix + '-' + index;
        const open = compact ? flyout === index : expanded === index;
        const groupButton = (
          <button
            type="button"
            className="supNavGroupButton"
            aria-expanded={open}
            aria-controls={groupId}
            aria-label={title}
            title={compact ? undefined : title}
            data-active={currentIndex === index}
            onClick={() => {
              if (compact) setFlyout(v => (v === index ? null : index));
              else setExpanded(!open ? index : null);
            }}
          >
            <Icon size={18} aria-hidden="true" />
            {!compact && <span>{title}</span>}
            {!compact && (open ? (
              <ChevronDown className="supChevron" size={15} aria-hidden="true" />
            ) : (
              <ChevronRight className="supChevron" size={15} aria-hidden="true" />
            ))}
          </button>
        );
        return (
          <div className={'supNavGroup' + (compact && open ? ' hasFlyout' : '')} key={title}>
            {compact && !open ? <Tooltip content={title} side="right">{groupButton}</Tooltip> : groupButton}
            <div className={'supNavLinks' + (compact ? ' isFlyout' : '')} id={groupId} hidden={!open}>
              {compact && <div className="supFlyoutTitle">{title}</div>}
              {items.map(([key, label, ItemIcon]) => (
                <a
                  key={key}
                  href={workspaceHref(project, key)}
                  title={label}
                  aria-label={label}
                  onClick={() => { setFlyout(null); onSelect?.(); }}
                  aria-current={key === section ? 'page' : undefined}
                >
                  <ItemIcon size={16} aria-hidden="true" />
                  <span>{label}</span>
                </a>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

function Wordmark({project}: {project: string}) {
  return (
    <a
      href={workspaceHref(project, 'dashboard')}
      className="supWordmark"
      aria-label="RoadGuard – Tổng quan đa dự án"
      title="RoadGuard – Tổng quan đa dự án"
    >
      <span><Route size={19} aria-hidden="true" /></span>
      <strong>RoadGuard</strong>
    </a>
  );
}

export function SupervisorNav({project, section, compact, toggleCompact}: {
  project: string; section: string; compact: boolean; toggleCompact: (compact: boolean) => void;
}) {
  return (
    <aside id="sup-rail" className="supRail">
      <div className="flex flex-col gap-3">
        <Wordmark project={project} />
        <QuickActionFab project={project} compact={compact} />
      </div>
      <NavGroups project={project} section={section} prefix="rail" compact={compact} />
      <button
        type="button"
        className="supCollapse"
        onClick={() => toggleCompact(!compact)}
        aria-label={compact ? 'Mở thanh điều hướng' : 'Thu gọn thanh điều hướng'}
        title={compact ? 'Mở thanh điều hướng' : 'Thu gọn thanh điều hướng'}
      >
        {compact ? <PanelLeftOpen size={19} aria-hidden="true" /> : <PanelLeftClose size={19} aria-hidden="true" />}
        <span>Thu gọn</span>
      </button>
    </aside>
  );
}

export function SupervisorNavDrawer({project, section, trigger, onClose}: {
  project: string; section: string; trigger: RefObject<HTMLButtonElement | null>; onClose: () => void;
}) {
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = drawer.current!;
    element.showModal();
    return () => {
      element.close();
      trigger.current?.focus({preventScroll: true});
    };
  }, [trigger]);
  useGSAP(() => {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.from(drawer.current, {x: -26, opacity: 0.65, duration: 0.18, ease: 'power2.out'});
    }
  }, {scope: drawer});
  return (
    <dialog
      className="supRailDrawer"
      ref={drawer}
      aria-label="Điều hướng"
      id="sup-mobile-nav"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="supDrawerBody">
        <div className="flex flex-col gap-3">
          <div className="supDrawerHeading">
            <Wordmark project={project} />
            <button type="button" className="supIconButton" aria-label="Đóng điều hướng" onClick={onClose}>
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <QuickActionFab project={project} compact={false} onSelect={onClose} />
        </div>
        <NavGroups project={project} section={section} prefix="drawer" onSelect={onClose} />
        <a className="supDrawerNotifications" href={workspaceHref(project, 'notifications')} onClick={onClose}>
          <Bell size={17} aria-hidden="true" /> Thông báo
        </a>
      </div>
    </dialog>
  );
}
