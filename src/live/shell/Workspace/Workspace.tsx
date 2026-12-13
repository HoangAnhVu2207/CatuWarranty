import {lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {useGSAP} from '@gsap/react';
import {gsap} from 'gsap';
import {ArrowLeft, LogOut, Menu, Route, UserCircle} from 'lucide-react';
import {ToastStack, ToastStackProvider} from '@/components/arc/toast-stack/toast-stack';
import ThemeSwitch from '@/components/arc/theme-switch/theme-switch';
import Tooltip from '@/components/arc/tooltip/tooltip';
import {useTheme} from '../../core/theme';
import {projects, type Project} from '../../core/schedule';
import {useResource} from '../../core/resource';
import {EmptyState, LoadingState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {navSection, readRoute, workspaceHref} from '../../core/navigation';
import {
  cancelPendingRestore,
  ensureScrollHistoryInit,
  handleHistoryNavigation,
  hasValidRestoreFocus,
  isRestoringHistory,
  replaceStatePreservingEntry,
  scheduleHistoryRestore,
  type HistoryTransition,
} from '../../core/scrollHistory';
import {MAX_SCROLL_STEP_PX, scrollToPosition} from '../../core/scrollToTarget';
import {SupervisorNav, SupervisorNavDrawer} from '../SupervisorNav/SupervisorNav';
import {ProjectPicker} from '../../shared/ProjectPicker/ProjectPicker';
import {NotificationBell} from '../../shared/NotificationBell/NotificationBell';
import {AppUserGuideButton} from '../../shared/AppUserGuide/AppUserGuide';
import {QuickJump} from '../QuickJump/QuickJump';
import Agenda from '../../Agenda/Agenda';
import {usePreviewConfig} from '../../core/preview';
import './Workspace.scss';

const Dashboard = lazy(() => import('../../Dashboard/Dashboard'));
const Profile = lazy(() => import('../../Profile/Profile'));
const Approvals = lazy(() => import('../../Approvals/Approvals'));
const UrgentSafety = lazy(() => import('../../UrgentSafety/UrgentSafety'));
const OfflineCoordination = lazy(() => import('../../OfflineCoordination/OfflineCoordination'));
const AiHub = lazy(() => import('../../AiHub/AiHub'));
const ModelValidation = lazy(() => import('../../ModelValidation/ModelValidation'));
const ActivityLog = lazy(() => import('../../ActivityLog/ActivityLog'));
const Detail = lazy(() => import('../../Task/Task'));
const SurveyIndex = lazy(() => import('../../Task/Task').then(module => ({default:module.SurveyIndex})));
const Analysis = lazy(() => import('../../Analysis/Analysis').then(module => ({default:module.Analysis})));
const Geometry = lazy(() => import('../../Geometry/Geometry').then(module => ({default:module.Geometry})));
const Repairs = lazy(() => import('../../Repairs/Repairs').then(module => ({default:module.Repairs})));
const ProjectForm = lazy(() => import('../../Project/Project').then(module => ({default:module.ProjectForm})));
const ProjectDetails = lazy(() => import('../../Project/Project').then(module => ({default:module.ProjectDetails})));
const Cases = lazy(() => import('../../Cases/Cases'));
const Inbox = lazy(() => import('../../Inbox/Inbox').then(module => ({default:module.Inbox})));
const Duties = lazy(() => import('../../Inbox/Inbox').then(module => ({default:module.Duties})));
const Reports = lazy(() => import('../../Operations/Operations').then(module => ({default:module.Reports})));
const Drones = lazy(() => import('../../DroneRegistry/DroneRegistry'));
const Personnel = lazy(() => import('../../Personnel/Personnel'));
const SystemAdmin = lazy(() => import('../../SystemAdmin/SystemAdmin'));
const TestSteps = lazy(() => import('../TestSteps/TestSteps').then(module => ({default:module.TestSteps})));

const readPath = () => location.hash.slice(2);
const localTools = new URLSearchParams(location.search).get('tools') === '1';

function isRetentionTargetRoute(routePath: string): boolean {
  const parsed = readRoute(routePath);
  if (parsed.kind !== 'system' || parsed.id !== 'retention' || !parsed.workId) return false;
  const qs = routePath.split('?')[1] ?? '';
  return new URLSearchParams(qs).get('tab') !== 'catalog';
}

function recordBack(project: string, kind: string, fromSurveyList: boolean, id?: string, workId?: string) {
  if (kind === 'survey' && fromSurveyList) return {href:workspaceHref(project,'surveys'), label:'Nhiệm vụ khảo sát', aria:'Về danh sách nhiệm vụ khảo sát'};
  if (['survey', 'field', 'plan'].includes(kind)) return {href:workspaceHref(project), label:'Lịch giám sát', aria:'Về lịch giám sát'};
  if (kind === 'repairs' && (id || workId)) return {href:workspaceHref(project,'repairs'), label:'Hồ sơ sửa chữa'};
  if (kind === 'notifications' && id) return {href:workspaceHref(project,'notifications'), label:'Thông báo'};
  if (kind === 'cases' && id) return {href:workspaceHref(project,'cases'), label:'Phản ánh'};
  return undefined;
}

export default function Workspace({userId,displayName,signOut,error}: {userId:string; displayName:string; signOut:()=>void; error:string}) {
  const {environment,capabilities} = usePreviewConfig();
  const {theme, changeTheme} = useTheme();
  const [path, setPath] = useState(readPath);
  const [compact, setCompact] = useState(() => localStorage.getItem('rg-sup-rail') === 'compact');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [revision, setRevision] = useState(0);
  const [navSeq, setNavSeq] = useState(0);
  const [lastProjects, setLastProjects] = useState<Project[]>();
  const main = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const pendingTransition = useRef<HistoryTransition | null>(null);
  const lastNavKind = useRef<'push' | 'restore'>('push');
  const lastRestoreHadSnapshot = useRef(false);
  const retentionScrollActive = useRef(false);
  const cancelRetentionScroll = useRef<(() => void) | null>(null);
  const retentionHoldCleanup = useRef<(() => void) | null>(null);
  const retentionShrinkCancel = useRef<(() => void) | null>(null);
  const retentionFocusCleanup = useRef<(() => void) | null>(null);
  const retentionFocusAborted = useRef(false);
  const retentionAbortCleanup = useRef<(() => void) | null>(null);
  const canAutoFocusRetention = useCallback(() => !retentionFocusAborted.current, []);
  const handleRetentionFocused = useCallback(() => {
    retentionAbortCleanup.current?.();
    retentionAbortCleanup.current = null;
  }, []);
  const {projectId, kind, id, workId} = readRoute(path);
  const screenPath = kind === 'dashboard' ? 'dashboard' : !kind && projectId ? projectId : path.split('?')[0];
  const state = useResource('projects/'+revision, projects);
  const available = state.error ? undefined : state.data ?? lastProjects;
  const project = projectId ? available?.find(row => row.projectId === projectId) : available?.[0];
  const projectKey = project?.projectId ?? '';
  const section = navSection(kind);
  const creating = kind === 'create-project';
  const back = recordBack(projectKey, kind, path.split('/')[1] === 'surveys', id, workId);
  useEffect(() => {if (state.data) setLastProjects(state.data);}, [state.data]);

  useEffect(() => {
    ensureScrollHistoryInit();

    const stopRetentionShrink = () => {
      retentionShrinkCancel.current?.();
      retentionShrinkCancel.current = null;
    };

    const releaseRetentionHold = () => {
      stopRetentionShrink();
      retentionHoldCleanup.current?.();
      retentionHoldCleanup.current = null;
    };

    const measureMainNaturalHeight = (el: HTMLElement) => {
      const rect = el.getBoundingClientRect();
      const last = el.lastElementChild as HTMLElement | null;
      const paddingBottom = parseFloat(getComputedStyle(el).paddingBottom) || 0;
      return last ? Math.ceil(last.getBoundingClientRect().bottom - rect.top + paddingBottom) : 0;
    };

    const clearRetentionFocusWait = () => {
      retentionFocusCleanup.current?.();
      retentionFocusCleanup.current = null;
    };

    const clearRetentionAbortWatch = () => {
      retentionAbortCleanup.current?.();
      retentionAbortCleanup.current = null;
    };

    const startRetentionAbortWatch = () => {
      clearRetentionAbortWatch();
      retentionFocusAborted.current = false;
      const abort = () => {
        retentionFocusAborted.current = true;
        clearRetentionFocusWait();
        clearRetentionAbortWatch();
      };
      const onWheel = (event: WheelEvent) => { if (event.isTrusted) abort(); };
      const onPointerDown = (event: PointerEvent) => { if (event.isTrusted) abort(); };
      const onKeyDown = (event: KeyboardEvent) => {
        if (!event.isTrusted) return;
        if (event.key === 'Tab' || event.key === 'ArrowUp' || event.key === 'ArrowDown'
          || event.key === 'PageUp' || event.key === 'PageDown' || event.key === 'Home' || event.key === 'End'
          || event.key === ' ' || event.ctrlKey || event.metaKey) {
          abort();
        }
      };
      window.addEventListener('wheel', onWheel, {passive: true});
      window.addEventListener('pointerdown', onPointerDown, {capture: true, passive: true});
      window.addEventListener('keydown', onKeyDown, {capture: true, passive: true});
      retentionAbortCleanup.current = () => {
        window.removeEventListener('wheel', onWheel);
        window.removeEventListener('pointerdown', onPointerDown, true);
        window.removeEventListener('keydown', onKeyDown, true);
      };
    };

    if (isRetentionTargetRoute(readPath())) {
      startRetentionAbortWatch();
    }

    const isRetentionLayoutReady = () => Boolean(main.current?.querySelector('.systemAdminPage'));

    const syncRetentionHold = () => {
      const el = main.current;
      if (!el || !retentionHoldCleanup.current) return;
      if (window.scrollY <= 1) {
        if (!retentionScrollActive.current) releaseRetentionHold();
        return;
      }
      // Never shrink minHeight against an empty <Suspense> fallback before SystemAdmin mounts!
      if (!isRetentionLayoutReady()) return;
      const naturalHeight = measureMainNaturalHeight(el);
      const rect = el.getBoundingClientRect();
      const topInDoc = window.scrollY + rect.top;
      const bottomInDoc = window.scrollY + rect.bottom;
      const trailing = Math.max(0, document.documentElement.scrollHeight - bottomInDoc);
      const needed = Math.ceil(window.scrollY + window.innerHeight - topInDoc - trailing);
      if (!retentionScrollActive.current && needed <= naturalHeight + 1) {
        releaseRetentionHold();
        return;
      }
      const currentMin = parseFloat(el.style.minHeight) || Infinity;
      el.style.minHeight = `${Math.max(naturalHeight, Math.ceil(Math.min(currentMin, needed)))}px`;
    };

    const runRetentionShrinkNow = () => {
      stopRetentionShrink();
      const el = main.current;
      if (!el || !retentionHoldCleanup.current) return;
      const naturalHeight = measureMainNaturalHeight(el);
      const rect = el.getBoundingClientRect();
      const topInDoc = window.scrollY + rect.top;
      const bottomInDoc = window.scrollY + rect.bottom;
      const trailing = Math.max(0, document.documentElement.scrollHeight - bottomInDoc);
      const naturalMax = Math.max(0, Math.ceil(topInDoc + naturalHeight + trailing) - window.innerHeight);
      if (window.scrollY <= naturalMax + 1) {
        releaseRetentionHold();
        return;
      }
      const excessScroll = Math.max(0, window.scrollY - naturalMax);
      const startWall = performance.now();
      const maxWallMs = Math.max(2500, Math.ceil(excessScroll / MAX_SCROLL_STEP_PX) * 160 + 800);
      let rafId = 0;
      let stopped = false;
      const cancel = () => {
        if (stopped) return;
        stopped = true;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        if (retentionShrinkCancel.current === cancel) retentionShrinkCancel.current = null;
      };
      retentionShrinkCancel.current = cancel;

      const step = (now: number) => {
        if (stopped || !retentionHoldCleanup.current || !main.current) {
          cancel();
          return;
        }
        const liveNatural = measureMainNaturalHeight(el);
        const liveRect = el.getBoundingClientRect();
        const liveTop = window.scrollY + liveRect.top;
        const liveBottom = window.scrollY + liveRect.bottom;
        const liveTrailing = Math.max(0, document.documentElement.scrollHeight - liveBottom);
        const liveNaturalMax = Math.max(0, Math.ceil(liveTop + liveNatural + liveTrailing) - window.innerHeight);
        if (window.scrollY <= liveNaturalMax + 1 || now - startWall > maxWallMs) {
          cancel();
          releaseRetentionHold();
          return;
        }
        const curMin = parseFloat(el.style.minHeight) || Math.ceil(liveRect.height);
        // Trim any invisible tail below the current viewport without moving scrollY, then step down <= 108px/frame to liveNatural.
        const neededForCurrentY = Math.ceil(window.scrollY + window.innerHeight - liveTop - liveTrailing);
        const effectiveCurMin = Math.min(curMin, Math.max(liveNatural, neededForCurrentY));
        const nextMin = Math.max(liveNatural, Math.ceil(effectiveCurMin - MAX_SCROLL_STEP_PX));
        if (nextMin <= liveNatural + 1) {
          cancel();
          releaseRetentionHold();
          return;
        }
        el.style.minHeight = `${nextMin}px`;
        rafId = requestAnimationFrame(step);
      };
      rafId = requestAnimationFrame(step);
    };

    const shrinkRetentionHoldToNatural = () => {
      stopRetentionShrink();
      const el = main.current;
      if (!el || !retentionHoldCleanup.current) return;
      if (isRetentionLayoutReady()) {
        runRetentionShrinkNow();
        return;
      }
      // Wait finitely for lazy SystemAdmin to mount so we shrink to the REAL page bound,
      // not the empty <Suspense> fallback (y -> 0)!
      let done = false;
      const obs = new MutationObserver(() => {
        if (done) return;
        if (isRetentionLayoutReady()) {
          done = true;
          obs.disconnect();
          window.clearTimeout(timer);
          if (retentionShrinkCancel.current === cancelWait) retentionShrinkCancel.current = null;
          runRetentionShrinkNow();
        }
      });
      const timer = window.setTimeout(() => {
        if (done) return;
        done = true;
        obs.disconnect();
        if (retentionShrinkCancel.current === cancelWait) retentionShrinkCancel.current = null;
        runRetentionShrinkNow();
      }, 4000);
      const cancelWait = () => {
        if (done) return;
        done = true;
        obs.disconnect();
        window.clearTimeout(timer);
        if (retentionShrinkCancel.current === cancelWait) retentionShrinkCancel.current = null;
      };
      retentionShrinkCancel.current = cancelWait;
      obs.observe(el, {childList: true, subtree: true});
    };

    const holdMainForRetentionTransition = () => {
      const el = main.current;
      if (!el || window.scrollY <= 0) return;
      releaseRetentionHold();
      const rect = el.getBoundingClientRect();
      const topInDoc = window.scrollY + rect.top;
      const bottomInDoc = window.scrollY + rect.bottom;
      const trailing = Math.max(0, document.documentElement.scrollHeight - bottomInDoc);
      const needed = Math.ceil(window.scrollY + window.innerHeight - topInDoc - trailing);
      el.style.minHeight = `${Math.max(Math.ceil(rect.height), needed)}px`;
      el.style.alignContent = 'start';
      const onScroll = () => syncRetentionHold();
      window.addEventListener('scroll', onScroll, {passive: true});
      retentionHoldCleanup.current = () => {
        window.removeEventListener('scroll', onScroll);
        el.style.minHeight = '';
        el.style.alignContent = '';
      };
    };

    const changed = () => {
      const transition = handleHistoryNavigation();
      // Dedupe paired popstate + hashchange for the same entry BEFORE touching any active transition/spacer!
      if (!transition) return;

      clearRetentionFocusWait();
      clearRetentionAbortWatch();
      cancelRetentionScroll.current?.();
      cancelRetentionScroll.current = null;
      releaseRetentionHold();

      const nextPath = readPath();
      const targetRetention = isRetentionTargetRoute(nextPath);
      pendingTransition.current = transition;
      lastNavKind.current = transition.kind;
      lastRestoreHadSnapshot.current = transition.kind === 'restore'
        && hasValidRestoreFocus(transition.snapshot, location.hash);

      if (targetRetention && !lastRestoreHadSnapshot.current) {
        startRetentionAbortWatch();
      } else {
        retentionFocusAborted.current = true;
      }

      if (transition.kind === 'push') {
        if (targetRetention && window.scrollY > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          retentionScrollActive.current = true;
          holdMainForRetentionTransition();
          cancelRetentionScroll.current = scrollToPosition(0, {
            onComplete: () => {
              cancelRetentionScroll.current = null;
              retentionScrollActive.current = false;
              releaseRetentionHold();
              if (retentionFocusAborted.current || document.querySelector('[role="dialog"]')) return;
              const focusRetention = () => {
                if (retentionFocusAborted.current) return true;
                const el = document.getElementById('report-retention-title');
                if (!el || !el.getClientRects().length) return false;
                el.focus({preventScroll: true});
                if (document.activeElement === el) {
                  clearRetentionAbortWatch();
                  return true;
                }
                return false;
              };
              if (!focusRetention() && main.current) {
                const onUserAbort = () => {
                  retentionFocusAborted.current = true;
                  clearRetentionFocusWait();
                  clearRetentionAbortWatch();
                };
                const obs = new MutationObserver(() => {
                  if (focusRetention()) clearRetentionFocusWait();
                });
                obs.observe(main.current, {childList: true, subtree: true});
                const timer = window.setTimeout(() => clearRetentionFocusWait(), 3000);
                window.addEventListener('wheel', onUserAbort, {passive: true});
                window.addEventListener('keydown', onUserAbort, {capture: true, passive: true});
                window.addEventListener('pointerdown', onUserAbort, {capture: true, passive: true});
                document.addEventListener('focusin', onUserAbort, true);
                retentionFocusCleanup.current = () => {
                  obs.disconnect();
                  window.clearTimeout(timer);
                  window.removeEventListener('wheel', onUserAbort);
                  window.removeEventListener('keydown', onUserAbort, true);
                  window.removeEventListener('pointerdown', onUserAbort, true);
                  document.removeEventListener('focusin', onUserAbort, true);
                };
              }
            },
            onCancel: () => {
              cancelRetentionScroll.current = null;
              retentionScrollActive.current = false;
              retentionFocusAborted.current = true;
              clearRetentionFocusWait();
              clearRetentionAbortWatch();
              // Do NOT force y to 0 on wheel/Tab cancel; only release phantom minHeight finitely within 108px/step.
              shrinkRetentionHoldToNatural();
            },
          });
        } else {
          retentionScrollActive.current = false;
          window.scrollTo({top: 0, left: window.scrollX, behavior: 'instant' as ScrollBehavior});
        }
      } else {
        retentionScrollActive.current = false;
      }

      setPath(nextPath);
      setMobileMenu(false);
      setNavSeq(value => value + 1);
    };
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener('popstate', changed);
    window.addEventListener('hashchange', changed);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('popstate', changed);
      window.removeEventListener('hashchange', changed);
      window.removeEventListener('focus', refresh);
      clearRetentionFocusWait();
      clearRetentionAbortWatch();
      cancelRetentionScroll.current?.();
      cancelRetentionScroll.current = null;
      releaseRetentionHold();
      cancelPendingRestore();
    };
  }, []);

  useLayoutEffect(() => {
    if (environment === 'docker') {
      window.name = 'roadguardDockerSup';
      if (screenPath) localStorage.setItem('rg-last-view', screenPath);
    }
    const content = main.current;
    const transition = pendingTransition.current;
    if (!transition || !content) return;
    pendingTransition.current = null;

    if (transition.kind === 'restore') {
      return scheduleHistoryRestore(content, transition.snapshot);
    }

    // On push to /reports/retention/:fileId (not ?tab=catalog), let RetentionPanel focus
    // #report-retention-title directly once without double-focusing <h1> first.
    if (isRetentionTargetRoute(path)) return;

    function focusTitle() {
      if (document.querySelector('[role="dialog"]:not([aria-modal="false"])')) return true;
      const heading = [...content!.querySelectorAll<HTMLElement>('h1')].find(node => node.getClientRects().length);
      if (!heading) return false;
      heading.tabIndex = -1;
      heading.focus({preventScroll: true});
      return document.activeElement === heading;
    }
    if (focusTitle()) return;
    const observer = new MutationObserver(() => {if (focusTitle()) observer.disconnect();});
    observer.observe(content, {childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'hidden']});
    return () => observer.disconnect();
  }, [screenPath, navSeq, environment]);

  useGSAP(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !main.current || lastNavKind.current === 'restore' || isRestoringHistory()) return;
    if (main.current.querySelector('.resourceLoading') && !main.current.querySelector('h1')) return;
    const targets = main.current.querySelectorAll('.rgKpiCard, .rgMediaCard, .rgGalleryCard');
    if (targets.length) {
      gsap.from(targets, {
        y: 12,
        opacity: 0,
        duration: 0.34,
        stagger: 0.04,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
    } else {
      const top = main.current.firstElementChild;
      if (top) {
        gsap.from(top, {
          y: 10,
          opacity: 0,
          duration: 0.28,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        });
      }
    }
  }, {scope: main, dependencies: [screenPath, projectKey], revertOnUpdate: true});

  function replaceDashboardQuery(query: string) {
    const next = 'dashboard' + (query ? '?' + query : '');
    replaceStatePreservingEntry('#/' + next);
    setPath(next);
  }

  function replaceAgendaQuery(query: string) {
    const base = projectKey || path.split('?')[0];
    const next = base + (query ? '?' + query : '');
    replaceStatePreservingEntry('#/' + next);
    setPath(next);
  }

  function replaceProjectSubQuery(subPath: string, query: string, push = false) {
    const next = projectKey + '/' + subPath + (query ? '?' + query : '');
    if (push) {
      location.hash = '#/' + next;
    } else {
      replaceStatePreservingEntry('#/' + next);
      setPath(next);
    }
  }

  function toggleRail(value: boolean) {
    localStorage.setItem('rg-sup-rail', value ? 'compact' : 'expanded');
    setCompact(value);
  }

  return <ToastStackProvider><div className={'supWorkspace'+(compact ? ' railCompact' : '')} data-route-kind={kind || 'agenda'}>
    <a href="#sup-main" className="supSkip" onClick={event=>{event.preventDefault(); main.current?.focus();}}>Đến nội dung chính</a>
    <SupervisorNav project={projectKey} section={section} compact={compact} toggleCompact={toggleRail}/>
    <div className="supWorkspaceBody">
      <header className="supAccountBar">
        <div className="supHeaderStart">
          <button ref={toggle} type="button" className="supMobileMenu supIconButton"
            aria-controls="sup-mobile-nav" aria-expanded={mobileMenu} aria-label="Mở điều hướng" onClick={()=>setMobileMenu(true)}>
            <Menu size={21} aria-hidden="true"/>
          </button>
          <a className="supMobileBrand" href={workspaceHref(projectKey, 'dashboard')}><Route size={20} aria-hidden="true"/>RoadGuard</a>
          {kind !== 'dashboard' && kind !== 'profile' && !creating && available?.length ? <ProjectPicker projects={available} value={projectKey}
            onChange={nextId => {
              location.hash = workspaceHref(nextId, section);
            }}/> : null}
        </div>
        <div className="supAccount">
          <QuickJump project={projectKey}/>
          <AppUserGuideButton project={projectKey}/>
          <Tooltip content={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}>
            <span><ThemeSwitch theme={theme} variant="rise" iconOnly label="Đổi giao diện Sáng / Tối" onThemeChange={changeTheme}/></span>
          </Tooltip>
          <NotificationBell project={projectKey} active={kind === 'notifications'}/>
          <span className="supAccountDivider" aria-hidden="true"/>
          <Tooltip content="Hồ sơ cá nhân">
            <a className="supAccountName" href="#/profile" aria-current={kind === 'profile' ? 'page' : undefined}
              style={{display:'inline-flex',alignItems:'center',gap:6,textDecoration:'none',color:'inherit'}}>
              <UserCircle size={17} aria-hidden="true"/><span>{displayName}</span>
            </a>
          </Tooltip>
          <Tooltip content="Đăng xuất">
            <button type="button" className="supIconButton supSignOut" aria-label="Đăng xuất" onClick={signOut}>
              <LogOut size={18} aria-hidden="true"/>
            </button>
          </Tooltip>
        </div>
      </header>
      {error && <p className="supShellError" role="alert">{error}</p>}
      {mobileMenu && <SupervisorNavDrawer project={projectKey} section={section} trigger={toggle} onClose={()=>setMobileMenu(false)}/>}
      <main id="sup-main" tabIndex={-1} ref={main} className="page liveWork">
        {back && <a className="supBack" href={back.href} aria-label={back.aria}>
          <ArrowLeft size={17} aria-hidden="true"/>{back.label}
        </a>}
        {!available && kind !== 'dashboard' && <ResourceState state={state} loading="Đang tải dự án…"/>}
        {available && !project && !creating && kind!=='notifications' && kind!=='dashboard' && kind!=='profile' &&
          <EmptyState title={available.length ? 'Dự án này ngoài phạm vi của bạn.' : 'Chưa có dự án trong phạm vi của bạn.'}>
            {available.length ? 'Chọn một dự án trong danh sách ở đầu trang.'
              : capabilities.createProject ? <a href="#/projects/new">Tạo dự án</a> : undefined}
          </EmptyState>}
        <Suspense fallback={<div className="supRouteLoading"><LoadingState label="Đang mở hồ sơ…"/></div>}>
          {creating ? capabilities.createProject
            ? <ProjectForm created={id=>{setRevision(value=>value+1);location.hash=workspaceHref(id,'project');}}/>
            : <EmptyState title="Chức năng tạo dự án chưa khả dụng."/>
          : kind === 'dashboard' ? <Dashboard projects={available} projectState={state}
            queryString={path.split('?')[1] ?? ''} onQueryChange={replaceDashboardQuery} onRefresh={() => setRevision(v => v + 1)}/>
          : kind === 'profile' ? <Profile userId={userId} displayName={displayName}/>
          : kind === 'notifications' ? <Inbox key={projectKey} project={projectKey} id={id}/>
          : project && (!kind ? <Agenda key={projectKey} project={projectKey} projectName={project.name}
            queryString={path.split('?')[1] ?? ''} onQueryChange={replaceAgendaQuery}/>
          : kind === 'approvals' ? <Approvals key={projectKey} project={projectKey} initialTab={id}
            queryString={path.split('?')[1] ?? ''}
            onQueryChange={(nextTab, query) => replaceProjectSubQuery(nextTab ? 'approvals/' + nextTab : 'approvals', query)}/>
          : kind === 'urgent' ? <UrgentSafety key={projectKey + '/' + (id ?? '')} project={projectKey} userId={userId} initialTab={id}/>
          : kind === 'offline' ? <OfflineCoordination key={projectKey} project={projectKey}/>
          : kind === 'ai' ? <AiHub key={projectKey} project={projectKey}/>
          : kind === 'ai-models' ? <ModelValidation key={projectKey} project={projectKey}
            queryString={path.split('?')[1] ?? ''}
            onQueryChange={query => replaceProjectSubQuery('ai-models', query)}/>
          : kind === 'activity' ? <ActivityLog key={projectKey} project={projectKey}
            queryString={path.split('?')[1] ?? ''}
            onQueryChange={query => replaceProjectSubQuery('activity', query)}/>
          : kind === 'project' || kind === 'lifecycle' ? <ProjectDetails key={projectKey} project={project}
            initialTab={kind === 'lifecycle' ? 'lifecycle' : 'info'}
            queryString={path.split('?')[1] ?? ''}
            onQueryChange={(nextTab, query) => replaceProjectSubQuery(nextTab === 'lifecycle' && kind === 'lifecycle' ? 'lifecycle' : 'project', query)}/>
          : kind === 'repairs' ? <Repairs key={projectKey} project={projectKey} pack={id} id={workId}/>
          : kind === 'geometry' || kind === 'coverage' ? <Geometry key={projectKey} project={projectKey}
            initialTab={kind === 'coverage' ? 'coverage' : 'map'}
            queryString={path.split('?')[1] ?? ''}
            onQueryChange={(nextTab, query, push) => replaceProjectSubQuery(nextTab === 'coverage' && kind === 'coverage' ? 'coverage' : 'geometry', query, push)}/>
          : kind === 'cases' ? <Cases key={projectKey} project={projectKey} caseId={id}
            queryString={path.split('?')[1] ?? ''}
            onQueryChange={query => replaceProjectSubQuery('cases', query)}/>
          : kind === 'duties' ? <Duties key={projectKey} project={projectKey}/>
          : kind === 'reports' ? <Reports key={projectKey} project={projectKey}
            queryString={path.split('?')[1] ?? ''}
            onQueryChange={query => replaceProjectSubQuery('reports', query)}/>
          : kind === 'system' ? <SystemAdmin key={projectKey} project={projectKey} projectName={project.name}
            retentionFile={id==='retention'?workId:undefined}
            preferRetentionFocus={id==='retention' && Boolean(workId) && !lastRestoreHadSnapshot.current && !retentionScrollActive.current}
            canAutoFocusRetention={canAutoFocusRetention}
            onRetentionFocused={handleRetentionFocused}
            onRetentionFileChange={id==='retention' ? nextId => replaceProjectSubQuery('reports/retention/' + nextId, '') : undefined}
            focusSeq={navSeq}
            queryString={path.split('?')[1] ?? ''}
            onQueryChange={query => replaceProjectSubQuery(id==='retention' && workId ? 'reports/retention/' + workId : 'system', query)}/>
          : kind === 'drones' ? <Drones/>
          : kind === 'personnel' ? <Personnel key={projectKey} project={projectKey}/>
          : kind === 'surveys' ? <SurveyIndex key={projectKey} project={projectKey}/>
          : kind === 'dataset' && id ? <Analysis project={projectKey} dataset={id} workId={workId}
            onSelectWork={(nextWorkId, replace) => replaceProjectSubQuery('dataset/' + id + '/' + nextWorkId, '', !replace)}/>
          : ['plan','field','survey'].includes(kind) && id ? <Detail key={kind+id} kind={kind} id={id} project={projectKey} occurrenceId={kind==='plan'?workId:undefined}/>
          : <EmptyState title="Không tìm thấy hồ sơ.">Chọn một chức năng từ thanh điều hướng.</EmptyState>)}
        </Suspense>
        {localTools && environment==='docker' && <Suspense><TestSteps project={project?.projectId}/></Suspense>}
      </main>
    </div>
  </div><ToastStack/></ToastStackProvider>;
}
