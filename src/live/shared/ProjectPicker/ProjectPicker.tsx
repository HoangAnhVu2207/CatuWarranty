import {useEffect, useMemo, useRef, useState} from 'react';
import {useGSAP} from '@gsap/react';
import {gsap} from 'gsap';
import {AlertTriangle, Check, ChevronDown, MapPin, Search, ShieldCheck} from 'lucide-react';
import {request} from '../../core/http';
import {useResource} from '../../core/resource';
import {cleanProjectCode, formatDate} from '../../core/labels';
import type {Project} from '../../core/schedule';
import './ProjectPicker.scss';

export type WarrantyOverview = {startDate?: string; endDate?: string; status?: string};
export type ProjectOverviewRow = {
  projectId: string;
  locality?: string | null;
  warranties?: WarrantyOverview[] | null;
  openDefects?: {value?: number | null; availability?: string};
  totalLengthMeters?: number | null;
};

function warrantyText(warranties?: WarrantyOverview[] | null) {
  if (!warranties?.length) return {text: 'Chưa ghi kỳ bảo hành', expiring: false};
  const active = warranties.find(w => w.status?.toUpperCase() === 'ACTIVE') ?? warranties[0];
  const from = formatDate(active.startDate, '');
  const to = formatDate(active.endDate, '');
  const range = from && to ? `${from} – ${to}` : to ? `Đến ${to}` : from ? `Từ ${from}` : 'Đang bảo hành';
  const endMs = active.endDate ? Date.parse(active.endDate) : NaN;
  const expiring = Number.isFinite(endMs) && endMs >= Date.now() && endMs - Date.now() <= 30 * 86400_000;
  return {text: `BH: ${range}`, expiring};
}

export function ProjectPicker({projects, value, onChange, externalOverviews, onOpenChange}: {
  projects: Project[];
  value: string;
  onChange: (projectId: string) => void;
  externalOverviews?: Map<string, ProjectOverviewRow>;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrap = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  useEffect(() => {
    onOpenChangeRef.current?.(open);
  }, [open]);

  const useExternalOverviews = externalOverviews !== undefined;
  const idList = useMemo(() => projects.map(p => p.projectId).join(','), [projects]);
  const overviews = useResource(
    !useExternalOverviews && idList ? 'project-overviews/' + idList : '',
    async signal => {
      if (useExternalOverviews || !projects.length) return [] as ProjectOverviewRow[];
      const params = new URLSearchParams();
      for (const p of projects) params.append('ids', p.projectId);
      const res = await request<ProjectOverviewRow[] | {items: ProjectOverviewRow[]}>(
        '/projects/overviews?' + params.toString(), {signal},
      );
      return Array.isArray(res) ? res : (res?.items ?? []);
    },
  );

  const overviewMap = useMemo(() => {
    if (externalOverviews !== undefined) return externalOverviews;
    const map = new Map<string, ProjectOverviewRow>();
    for (const row of overviews.data ?? []) map.set(row.projectId, row);
    return map;
  }, [externalOverviews, overviews.data]);

  const current = projects.find(p => p.projectId === value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(p => {
      const ov = overviewMap.get(p.projectId);
      return `${p.projectCode} ${p.name} ${ov?.locality ?? ''}`.toLowerCase().includes(q);
    });
  }, [projects, query, overviewMap]);

  useEffect(() => {
    if (!open) return;
    searchInput.current?.focus({preventScroll: true});
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !wrap.current?.contains(e.target)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        trigger.current?.focus();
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

  function choose(id: string) {
    setOpen(false);
    setQuery('');
    if (id && id !== value) onChange(id);
    trigger.current?.focus();
  }

  return <div className="supProjectPickerWrap" ref={wrap}>
    <span className="supPickerCaption" aria-hidden="true">Dự án</span>
    <div className="supPickerControl">
      {/* Giữ native select đồng bộ cho screen reader & các bài kiểm Playwright selectOption */}
      <select className="supPickerNative" aria-label="Dự án" tabIndex={-1} value={value}
        onChange={e => onChange(e.target.value)}>
        {!current && <option value="">Chọn dự án</option>}
        {projects.map(row => <option key={row.projectId} value={row.projectId}>
          {row.name} · {cleanProjectCode(row.projectCode)}
        </option>)}
      </select>
      <button ref={trigger} type="button" className="supPickerTrigger"
        aria-expanded={open} aria-haspopup="listbox" aria-controls={open ? 'sup-project-popover' : undefined}
        aria-label={current ? `Dự án đang chọn: ${current.name}` : 'Chọn dự án'}
        onClick={() => setOpen(v => !v)}>
        {current ? <span className="supPickerSummary">
          <span className="supPickerName" title={current.name}>{current.name}</span>
        </span> : <span className="supPickerPlaceholder">Chọn dự án trong phạm vi</span>}
        <ChevronDown size={16} aria-hidden="true" className={'supPickerArrow' + (open ? ' isOpen' : '')}/>
      </button>
    </div>

    {open && <div id="sup-project-popover" ref={popup} className="supPickerPopover" role="region" aria-label="Danh sách dự án">
      <div className="supPickerSearchBox">
        <Search size={15} aria-hidden="true"/>
        <input ref={searchInput} type="search" value={query} onChange={e => setQuery(e.target.value)}
          placeholder="Tìm theo mã dự án, tên công trình hoặc địa bàn…" aria-label="Tìm dự án"/>
        <span className="supPickerCount">{filtered.length}/{projects.length}</span>
      </div>
      <div className="supPickerCards" role="listbox" aria-label="Chọn dự án">
        {!filtered.length ? <p className="supPickerEmpty">Không có dự án khớp từ khóa.</p>
          : filtered.map(row => {
            const ov = overviewMap.get(row.projectId);
            const wt = warrantyText(ov?.warranties);
            const selected = row.projectId === value;
            const openDefects = ov?.openDefects?.availability === 'AVAILABLE' && typeof ov.openDefects.value === 'number'
              ? ov.openDefects.value : null;
            return <button key={row.projectId} type="button" role="option" aria-selected={selected}
              className={'supPickerCard' + (selected ? ' isSelected' : '')}
              onClick={() => choose(row.projectId)}>
              <div className="supPickerCardTop">
                <span className="supPickerCardCode">{cleanProjectCode(row.projectCode)}</span>
                <div className="supPickerCardBadges">
                  {openDefects !== null && <span className={'supPickerDefects' + (openDefects > 0 ? ' hasOpen' : '')}>
                    {openDefects} lỗi mở
                  </span>}
                  {wt.expiring && <span className="supPickerExpireBadge">
                    <AlertTriangle size={12} aria-hidden="true"/>Sắp hết BH
                  </span>}
                  {selected && <Check size={15} aria-hidden="true" className="supPickerCheck"/>}
                </div>
              </div>
              <strong className="supPickerCardTitle">{row.name}</strong>
              <div className="supPickerCardMeta">
                <span className="supPickerMetaItem">
                  <ShieldCheck size={13} aria-hidden="true"/>{wt.text}
                </span>
                {ov?.locality && <span className="supPickerMetaItem">
                  <MapPin size={13} aria-hidden="true"/>{ov.locality}
                </span>}
              </div>
            </button>;
          })}
      </div>
    </div>}
  </div>;
}
