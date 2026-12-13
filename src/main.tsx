import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, ArrowUpRight, CalendarDays, ChevronRight, Film, ListChecks, Map as MapIcon, PanelLeft, PanelLeftClose, Route } from 'lucide-react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import Calendar from './calendar/Calendar';
import Activity from './calendar/Activity';
import { dossiers, events } from './calendar/activities';
import Review from './reviews/Review';
import Media from './media/Media';
import './shell.scss';
import './styles/typography.scss';

const Geometry = lazy(() => import('./geometry/Geometry'));
const sections = [
  ['calendar', 'Lịch giám sát', CalendarDays], ['reviews', 'Cần duyệt', ListChecks],
  ['geometry', 'Tuyến và đoạn', MapIcon], ['video', 'Video khảo sát', Film]
] as const;

function subscribe(update: () => void) {
  window.addEventListener('popstate', update);
  window.addEventListener('hashchange', update);
  return () => {
    window.removeEventListener('popstate', update);
    window.removeEventListener('hashchange', update);
  };
}
function route() { return location.hash.slice(2) || 'calendar'; }
function navigate(path: string) {
  if (path === route()) return;
  history.pushState({ fromStudioPage: true }, '', '#/' + path);
  window.dispatchEvent(new Event('popstate'));
}

function App() {
  const path = useSyncExternalStore(subscribe, route);
  const [section, id] = path.split('/');
  const activity = section === 'activities' && events.find(item => item.id === id);
  const selected = Number(id ?? 0);
  const [done, setDone] = useState<number[]>([]);
  const [narrow, setNarrow] = useState(() => localStorage.getItem('sup.compactNav') === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);
  const container = useRef<HTMLElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  const active = section === 'activities' ? 'calendar' : section;
  const label = activity ? activity.title : sections.find(([key]) => key === active)?.[1] ?? 'Không tìm thấy';
  useGSAP(() => {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      gsap.fromTo('.page', {opacity: .85}, {opacity: 1, duration: .16, clearProps: 'opacity'});
  }, { scope: container, dependencies: [path] });
  useEffect(() => {
    setMobileOpen(false);
    window.scrollTo(0, 0);
    container.current?.querySelector<HTMLElement>('.page')?.focus({preventScroll: true});
  }, [path]);
  useEffect(() => {
    if (!mobileOpen) return;
    function close(event: KeyboardEvent) {
      if (event.key === 'Escape') { setMobileOpen(false); menu.current?.focus(); }
    }
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [mobileOpen]);

  function go(target: string) { setMobileOpen(false); navigate(target); }
  function openReview(index: number) { go('reviews/' + index); }
  function toggleSidebar() {
    localStorage.setItem('sup.compactNav', String(!narrow));
    setNarrow(!narrow);
  }
  function back() { if (history.state?.fromStudioPage) history.back(); else go('calendar'); }

  return <div className={'shell' + (narrow ? ' compact' : '')}>
    {mobileOpen && <button className="navBackdrop" aria-label="Đóng menu" onClick={() => { setMobileOpen(false); menu.current?.focus(); }} />}
    <aside id="sup-nav" className={'side' + (mobileOpen ? ' open' : '')}>
      <div className="brand"><span><Route size={22}/></span><b>RoadGuard</b></div>
      <div className="workspaceName">Không gian giám sát</div>
      <nav>{sections.map(([key, name, Icon]) => <button key={key} title={name} aria-label={name}
        aria-current={key === active ? 'page' : undefined} onClick={() => go(key)}>
        <Icon size={19}/><span>{name}</span>{key === 'reviews' && <small>{dossiers.length - done.length}</small>}
      </button>)}</nav>
      <div className="sideFoot"><a href="https://localhost:8743/" target="_blank" rel="noreferrer" aria-label="Mở Studio kiểm thử" title="Mở Studio kiểm thử"><ArrowUpRight size={16}/><span>Mở Studio kiểm thử</span></a>
        <div className="user"><b>GS</b><span>Giám sát viên<small>Supervisor</small></span></div></div>
    </aside>
    <main ref={container}><header>
      <div className="breadcrumbs">
        <button className="mobileNav" ref={menu} aria-label="Menu" aria-controls="sup-nav" aria-expanded={mobileOpen} onClick={() => setMobileOpen(!mobileOpen)}><PanelLeft size={19}/></button>
        <button className="desktopNav" aria-controls="sup-nav" aria-expanded={!narrow} aria-label={narrow ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'} onClick={toggleSidebar}>{narrow ? <PanelLeft size={19}/> : <PanelLeftClose size={19}/>}</button>
        {section !== 'calendar' && <button className="backNav" onClick={back} aria-label="Quay lại"><ArrowLeft size={16}/> Quay lại</button>}
        <span className="crumbLabel">Điều hành <ChevronRight size={13}/> <strong>{label}</strong></span>
      </div>
      <span className="demo"><i/> Dữ liệu mẫu</span>
    </header>
    <div className="page" key={path} tabIndex={-1}>
      {section === 'calendar' ? <Calendar open={openReview} done={done} media={() => go('video/kd-baseline')} visit={go}/>
        : section === 'reviews' && dossiers[selected] ? <Review selected={selected} setSelected={openReview} done={done} map={() => go('geometry')} submit={() => setDone(items => items.includes(selected) ? items : [...items, selected])}/>
        : section === 'geometry' ? <Suspense fallback={<p>Đang mở bản đồ…</p>}><Geometry/></Suspense>
        : section === 'video' && (!id || id === 'kd-baseline') ? <Media/>
        : activity ? <Activity activity={activity}/>
        : <h1>Không tìm thấy hồ sơ mẫu</h1>}
    </div></main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<App/>);

