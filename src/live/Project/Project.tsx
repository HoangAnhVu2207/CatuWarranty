import {lazy,Suspense,useEffect,useMemo,useRef,useState,type DragEvent,type FormEvent} from 'react';
import {
  ArrowLeft,ArrowUpRight,CalendarRange,CheckCircle2,Circle,Compass,FileText,FolderOpen,FolderPlus,ShieldCheck,UploadCloud,UserCheck,Workflow,X,
} from 'lucide-react';
import {loadProjectSurfaceFrames} from '../shared/RouteMap/surface-frames.api';
import {workspaceHref} from '../core/navigation';
import {activeManagers,createProject,handovers,projectOverview,ProjectPdfError,type ProjectUpload,type Warranty} from './Project.api';
import {useResource} from '../core/resource';
import {EmptyState,LoadingState,ResourceState} from '../shared/ResourceState/ResourceState';
import {StatusPill} from '../shared/RecordMeta/RecordMeta';
import {TabBar} from '../shared/TabBar/TabBar';
import {errorText} from '../core/http';
import {cleanProjectCode,formatDate} from '../core/labels';
import {ProjectManagement} from './ProjectManagement';
import type {Project} from '../core/schedule';
import './Project.scss';

const Lifecycle = lazy(() => import('../Operations/Operations').then(m => ({default: m.Lifecycle})));

type ProjectTab = 'info' | 'handover' | 'lifecycle';
const VALID_PROJECT_TABS: ProjectTab[] = ['info', 'handover', 'lifecycle'];

function readProjectTab(queryString: string, fallback: ProjectTab): ProjectTab {
  const fromQuery = new URLSearchParams(queryString).get('tab');
  return fromQuery && VALID_PROJECT_TABS.includes(fromQuery as ProjectTab) ? (fromQuery as ProjectTab) : fallback;
}

function warrantySummary(warranties?: Warranty[]): {
  state: 'active' | 'expiring' | 'expired' | 'missing';
  tone: 'ok' | 'wait' | 'issue';
  label: string;
  detail: string;
} {
  if (!warranties || warranties.length === 0) {
    return {
      state: 'missing',
      tone: 'wait',
      label: 'Chưa ghi nhận hạn bảo hành',
      detail: 'Bổ sung kỳ bảo hành tại tab Bàn giao & bảo hành để theo dõi hiệu lực.',
    };
  }
  const dated = warranties.filter(w => Boolean(w.endDate)).sort((a, b) => (b.endDate ?? '').localeCompare(a.endDate ?? ''));
  const latest = dated[0] ?? warranties[0];
  if (!latest?.endDate) {
    return {
      state: 'missing',
      tone: 'wait',
      label: 'Thiếu ngày hết hạn bảo hành',
      detail: 'Kỳ bảo hành hiện chưa có ngày kết thúc cụ thể.',
    };
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  const endMs = Date.parse(latest.endDate + 'T23:59:59+07:00');
  const todayMs = Date.parse(todayIso + 'T00:00:00+07:00');
  const daysLeft = Math.ceil((endMs - todayMs) / 86_400_000);
  const rangeText = `${formatDate(latest.startDate, 'Chưa ghi')} – ${formatDate(latest.endDate, latest.endDate)}`;
  if (latest.endDate < todayIso) {
    return {
      state: 'expired',
      tone: 'issue',
      label: 'Đã hết hạn bảo hành',
      detail: `${rangeText} (đã quá hạn ${Math.abs(daysLeft)} ngày)`,
    };
  }
  if (daysLeft <= 30) {
    return {
      state: 'expiring',
      tone: 'wait',
      label: `Sắp hết bảo hành (còn ${daysLeft} ngày)`,
      detail: rangeText,
    };
  }
  return {
    state: 'active',
    tone: 'ok',
    label: `Còn hiệu lực bảo hành (${daysLeft} ngày)`,
    detail: rangeText,
  };
}

export function ProjectForm({created}:{created:(project:string)=>void}){
  const managers=useResource('active-pm',activeManagers);
  const [nameVal,setNameVal]=useState('');
  const [codeVal,setCodeVal]=useState('');
  const [pmVal,setPmVal]=useState('');
  const [fromVal,setFromVal]=useState('');
  const [toVal,setToVal]=useState('');
  const [selectedFile,setSelectedFile]=useState<File|null>(null);
  const [dragging,setDragging]=useState(false);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const [fieldError,setFieldError]=useState('');
  const [dateError,setDateError]=useState('');
  const [pdfError,setPdfError]=useState('');
  const fileInputRef=useRef<HTMLInputElement>(null);
  const controller=useRef(new AbortController());
  const upload=useRef<ProjectUpload>(undefined);
  const creation=useRef<{key:string;fingerprint:string}>(undefined);
  const working=useRef(false);
  useEffect(()=>{
    const current=new AbortController();controller.current=current;
    return ()=>current.abort();
  },[]);

  const warrantyDays = useMemo(() => {
    if (!fromVal || !toVal) return null;
    const s = Date.parse(fromVal + 'T00:00:00');
    const e = Date.parse(toVal + 'T00:00:00');
    if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
    return Math.round((e - s) / 86_400_000);
  }, [fromVal, toVal]);

  const checks = {
    identity: Boolean(nameVal.trim() && codeVal.trim()),
    manager: Boolean(pmVal.trim()),
    dates: Boolean(fromVal && toVal && warrantyDays !== null && warrantyDays > 0),
    pdf: Boolean(selectedFile && selectedFile.name.toLowerCase().endsWith('.pdf') && selectedFile.size > 0 && selectedFile.size <= 20 * 1024 * 1024),
  };
  const readyCount = Object.values(checks).filter(Boolean).length;
  const selectedPmName = managers.data?.find(m => m.userId === pmVal)?.displayName ?? '';

  function pickFile(file: File | null) {
    upload.current = undefined;
    creation.current = undefined;
    setPdfError('');
    setSelectedFile(file);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    if (busy) return;
    const dropped = event.dataTransfer.files?.[0] ?? null;
    if (dropped) {
      pickFile(dropped);
      if (fileInputRef.current) {
        const dt = new DataTransfer();
        dt.items.add(dropped);
        fileInputRef.current.files = dt.files;
      }
    }
  }

  function formatFileSize(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${bytes} B`;
  }

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if (working.current) return;
    const target=event.currentTarget;
    const form=new FormData(target);
    const value=(name:string)=>String(form.get(name)??'').trim();
    const fields={name:value('name'),code:value('code'),primaryPmId:value('pm'),handoverDate:value('from'),warrantyEndDate:value('to')};
    const formFile=form.get('pdf');
    const file = (formFile instanceof File && formFile.size > 0) ? formFile : selectedFile;
    setError('');
    setFieldError('');
    setDateError('');
    setPdfError('');
    if (!fields.name || !fields.code) {
      setFieldError('Vui lòng nhập đầy đủ Tên dự án và Mã dự án.');
      return;
    }
    if (!fields.primaryPmId) {
      setFieldError('Vui lòng chọn Quản lý dự án phụ trách.');
      return;
    }
    if (!fields.handoverDate || !fields.warrantyEndDate) {
      setDateError('Vui lòng chọn đầy đủ Ngày bàn giao và Ngày hết bảo hành.');
      return;
    }
    if (fields.warrantyEndDate<=fields.handoverDate){
      setDateError('Ngày hết bảo hành phải sau ngày bàn giao.');
      const warranty = target.elements.namedItem('to');
      if (warranty instanceof HTMLInputElement) warranty.focus();
      return;
    }
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.pdf') || file.size<=0 || file.size>20*1024*1024){
      setPdfError('Chỉ chấp nhận tệp PDF (.pdf) khác rỗng, dung lượng tối đa 20 MB.');
      return;
    }
    const header = await file.slice(0, 5).text().catch(() => '');
    if (header !== '%PDF-') {
      setPdfError('Nội dung tệp không đúng định dạng PDF hợp lệ (%PDF-). Vui lòng chọn lại tệp PDF.');
      return;
    }
    upload.current ??= {file,keys:{},tags:[]};
    const fingerprint=JSON.stringify(fields);
    if (creation.current?.fingerprint!==fingerprint) creation.current={key:crypto.randomUUID(),fingerprint};
    working.current=true;
    setBusy(true);
    const signal=controller.current.signal;
    try {
      const result=await createProject(fields,upload.current,creation.current.key,signal,setStatus);
      if (!signal.aborted) created(result.projectId);
    } catch (cause) {
      if (!signal.aborted) {
        setStatus('');
        if (cause instanceof ProjectPdfError) setPdfError(cause.message);
        else setError(errorText(cause));
      }
    } finally {
      working.current=false;
      if (!signal.aborted) setBusy(false);
    }
  }

  return <section className="projectCreatePage">
    <div className="projectCreateTop">
      <a className="projectCreateBack" href="#/dashboard">
        <ArrowLeft size={15} aria-hidden="true"/>Tổng quan đa dự án
      </a>
      <div className="projectCreateHeadline">
        <div className="projectCreateTitleRow">
          <span className="projectCreateIcon" aria-hidden="true"><FolderPlus size={22}/></span>
          <div>
            <h1>Tạo dự án mới</h1>
            <p>Khởi tạo hồ sơ tuyến bảo hành, phân công Quản lý dự án chính và đính kèm biên bản bàn giao PDF.</p>
          </div>
        </div>
        <span className="projectCreateStepPill">{readyCount}/4 mục sẵn sàng</span>
      </div>
    </div>

    <div className="projectCreateGrid">
      <form className="panel projectCreateForm" onSubmit={submit} noValidate>
        <div className="projectCreateSection">
          <div className="projectSectionHead">
            <span className="projectStepNum">1</span>
            <div>
              <h2>Thông tin cơ bản &amp; Phụ trách</h2>
              <p>Tên tuyến công trình, mã nhận diện và Quản lý dự án (PM) chịu trách nhiệm triển khai.</p>
            </div>
          </div>

          <fieldset className="projectCreateFields" disabled={busy}>
            <div className="projectFields">
              <label className="projectInputGroup">
                <span>Tên dự án <em>*</em></span>
                <input
                  required
                  name="name"
                  maxLength={240}
                  value={nameVal}
                  onChange={e => { setNameVal(e.target.value); setFieldError(''); }}
                  placeholder="Ví dụ: Đường Kênh Đông 2 · Giai đoạn 2"
                />
              </label>
              <label className="projectInputGroup">
                <span>Mã dự án <em>*</em></span>
                <input
                  required
                  name="code"
                  maxLength={50}
                  value={codeVal}
                  onChange={e => { setCodeVal(e.target.value); setFieldError(''); }}
                  placeholder="Ví dụ: DKD2-2026"
                />
              </label>
            </div>
            <label className="projectInputGroup">
              <span>Quản lý dự án phụ trách (PM) <em>*</em></span>
              <select
                name="pm"
                required
                value={pmVal}
                onChange={e => { setPmVal(e.target.value); setFieldError(''); }}
              >
                <option value="">— Chọn quản lý dự án đang hoạt động —</option>
                {managers.data?.map(pm => (
                  <option key={pm.userId} value={pm.userId}>{pm.displayName}</option>
                ))}
              </select>
            </label>
            <ResourceState state={managers} loading="Đang tải danh sách Quản lý dự án…"/>
            {fieldError && <p className="projectFieldError" role="alert">{fieldError}</p>}
          </fieldset>
        </div>

        <div className="projectCreateDivider" aria-hidden="true"/>

        <div className="projectCreateSection">
          <div className="projectSectionHead">
            <span className="projectStepNum">2</span>
            <div>
              <h2>Thời gian bàn giao &amp; Bảo hành</h2>
              <p>Xác định mốc bắt đầu bàn giao đưa vào sử dụng và ngày hết hiệu lực bảo hành.</p>
            </div>
          </div>

          <fieldset className="projectCreateFields" disabled={busy}>
            <div className="projectFields">
              <label className="projectInputGroup">
                <span>Ngày bàn giao <em>*</em></span>
                <input
                  required
                  type="date"
                  name="from"
                  value={fromVal}
                  onChange={e => { setFromVal(e.target.value); setDateError(''); }}
                />
              </label>
              <label className="projectInputGroup">
                <span>Ngày hết bảo hành <em>*</em></span>
                <input
                  required
                  type="date"
                  name="to"
                  value={toVal}
                  aria-invalid={Boolean(dateError)}
                  aria-describedby={dateError ? 'project-date-error' : undefined}
                  onChange={e => { setToVal(e.target.value); setDateError(''); }}
                />
              </label>
            </div>
            {warrantyDays !== null && warrantyDays > 0 && !dateError && (
              <div className="projectDurationBadge">
                <CalendarRange size={14} aria-hidden="true"/>
                <span>Thời hạn bảo hành: <strong>{warrantyDays.toLocaleString('vi-VN')} ngày</strong> ({formatDate(fromVal)} → {formatDate(toVal)})</span>
              </div>
            )}
            {dateError && <p id="project-date-error" className="projectFieldError" role="alert">{dateError}</p>}
          </fieldset>
        </div>

        <div className="projectCreateDivider" aria-hidden="true"/>

        <div className="projectCreateSection">
          <div className="projectSectionHead">
            <span className="projectStepNum">3</span>
            <div>
              <h2>Hồ sơ biên bản bàn giao (PDF)</h2>
              <p>Tệp PDF sẽ được máy chủ xác minh định dạng và mã băm SHA-256 trước khi lưu dự án.</p>
            </div>
          </div>

          <fieldset className="projectCreateFields" disabled={busy}>
            <label
              className={'projectDropzone' + (dragging ? ' isDragging' : '') + (selectedFile ? ' hasFile' : '') + (pdfError ? ' hasError' : '')}
              onDragOver={e => { e.preventDefault(); if (!busy) setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
            >
              <input
                ref={fileInputRef}
                className="projectDropzoneInput"
                required
                type="file"
                accept="application/pdf,.pdf"
                name="pdf"
                aria-label="Tệp biên bản bàn giao (PDF)"
                aria-invalid={Boolean(pdfError)}
                aria-describedby={pdfError ? 'project-pdf-limit project-pdf-error' : 'project-pdf-limit'}
                onChange={e => pickFile(e.target.files?.[0] ?? null)}
              />
              {selectedFile ? (
                <div className="projectFilePicked">
                  <span className="projectFilePickedIcon"><FileText size={20} aria-hidden="true"/></span>
                  <div className="projectFilePickedMeta">
                    <strong>{selectedFile.name}</strong>
                    <span>{formatFileSize(selectedFile.size)} · Nhấp để đổi tệp khác</span>
                  </div>
                  <button
                    type="button"
                    className="projectFileClearBtn"
                    aria-label="Bỏ chọn tệp PDF"
                    onClick={e => {
                      e.preventDefault();
                      e.stopPropagation();
                      pickFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                  >
                    <X size={15} aria-hidden="true"/>
                  </button>
                </div>
              ) : (
                <div className="projectDropzoneEmpty">
                  <span className="projectDropzoneIcon"><UploadCloud size={22} aria-hidden="true"/></span>
                  <strong>Chọn tệp PDF hoặc kéo thả vào đây</strong>
                  <span id="project-pdf-limit">Định dạng PDF (.pdf) · Dung lượng tối đa 20 MB</span>
                </div>
              )}
            </label>
            {pdfError && <p id="project-pdf-error" className="projectFieldError" role="alert">{pdfError}</p>}
          </fieldset>
        </div>

        {status && <p className="projectStatusBanner" role="status">{status}</p>}
        {error && <p className="projectErrorBanner" role="alert">{error}</p>}

        <div className="projectCreateFooter">
          <a className="secondary projectCancelLink" href="#/dashboard">Hủy bỏ</a>
          <button type="submit" className="primary projectSubmitBtn" disabled={busy || !managers.data?.length}>
            <FolderPlus size={16} aria-hidden="true"/>
            <span>{busy ? 'Đang tải PDF & lưu dự án…' : 'Lưu & tạo dự án'}</span>
          </button>
        </div>
      </form>

      <aside className="panel projectCreateAside" aria-label="Tóm tắt điều kiện khởi tạo dự án">
        <div className="projectAsideHead">
          <h2>Kiểm tra hồ sơ</h2>
          <span className="projectAsideCount">{readyCount}/4</span>
        </div>
        <div className="projectProgressTrack" aria-hidden="true">
          <div className="projectProgressFill" style={{width: `${(readyCount / 4) * 100}%`}}/>
        </div>

        <ul className="projectChecklist">
          <li className={checks.identity ? 'isDone' : ''}>
            {checks.identity ? <CheckCircle2 size={16} aria-hidden="true"/> : <Circle size={16} aria-hidden="true"/>}
            <div>
              <strong>Tên &amp; Mã dự án</strong>
              <span>{checks.identity ? `${codeVal.trim()} · ${nameVal.trim()}` : 'Chưa nhập đầy đủ'}</span>
            </div>
          </li>
          <li className={checks.manager ? 'isDone' : ''}>
            {checks.manager ? <CheckCircle2 size={16} aria-hidden="true"/> : <Circle size={16} aria-hidden="true"/>}
            <div>
              <strong>Quản lý dự án (PM)</strong>
              <span>{selectedPmName || 'Chưa phân công'}</span>
            </div>
          </li>
          <li className={checks.dates ? 'isDone' : ''}>
            {checks.dates ? <CheckCircle2 size={16} aria-hidden="true"/> : <Circle size={16} aria-hidden="true"/>}
            <div>
              <strong>Kỳ bảo hành hợp lệ</strong>
              <span>{checks.dates ? `${formatDate(fromVal)} → ${formatDate(toVal)}` : 'Ngày hết hạn phải sau ngày bàn giao'}</span>
            </div>
          </li>
          <li className={checks.pdf ? 'isDone' : ''}>
            {checks.pdf ? <CheckCircle2 size={16} aria-hidden="true"/> : <Circle size={16} aria-hidden="true"/>}
            <div>
              <strong>Biên bản bàn giao PDF</strong>
              <span>{selectedFile ? `${selectedFile.name} (${formatFileSize(selectedFile.size)})` : 'Chưa chọn tệp PDF'}</span>
            </div>
          </li>
        </ul>

        <div className="projectAsideNote">
          <UserCheck size={16} aria-hidden="true"/>
          <p>Sau khi tạo thành công, Quản lý dự án được phân công có thể dựng tim tuyến, phân đoạn và giao nhiệm vụ khảo sát drone ngay lập tức.</p>
        </div>
      </aside>
    </div>
  </section>;
}

export function ProjectDetails({
  project,
  initialTab = 'info',
  queryString = '',
  onQueryChange,
}: {
  project: Project;
  initialTab?: ProjectTab;
  queryString?: string;
  onQueryChange?: (tab: ProjectTab, query: string) => void;
}){
  const [activeTab, setActiveTabState] = useState<ProjectTab>(() => readProjectTab(queryString, initialTab));
  const [warrantyTick, setWarrantyTick] = useState(0);
  const documents=useResource(project.projectId,signal=>handovers(project.projectId,signal));
  const overview=useResource(`project-warranty/${project.projectId}/${warrantyTick}`,signal=>projectOverview(project.projectId,signal));
  const framesState=useResource('surface-gallery/'+project.projectId,()=>loadProjectSurfaceFrames(project.projectId));
  const heroFrame = framesState.data?.frames?.[0];
  const heroSrc = heroFrame ? `/api/v1/files/${encodeURIComponent(heroFrame.frameFileId)}/content` : '/media/survey-surface.webp';
  const [observed,setObserved] = useState<{name?:string; manager?:string}>({});

  useEffect(() => {
    setActiveTabState(readProjectTab(queryString, initialTab));
  }, [initialTab, queryString]);

  function setActiveTab(next: ProjectTab) {
    setActiveTabState(next);
    onQueryChange?.(next, next === 'info' ? '' : 'tab=' + next);
  }

  const warranty = useMemo(() => warrantySummary(overview.data?.warranties), [overview.data]);

  return <section className="stack projectDetails">
    <header className="projectHeroBanner">
      <img src={heroSrc} alt={observed.name || project.name}/>
      <div className="projectHeroScrim" aria-hidden="true"/>
      <div className="projectHeroContent">
        <div className="projectHeroMeta">
          <span className="projectCodeBadge">{cleanProjectCode(project.projectCode)}</span>
          <span>Hồ sơ dự án</span>
        </div>
        <h1>{observed.name || project.name}</h1>
      </div>
      <a className="projectHeroAction" href={workspaceHref(project.projectId, 'geometry')}>
        <Compass size={16} aria-hidden="true"/>Mở Tuyến &amp; Phạm vi bảo hành
      </a>
    </header>

    {/* Pinned Warranty Strip — consistent across Thông tin / Bàn giao & bảo hành / Vòng đời */}
    <div className="panel projectWarrantyPin" data-warranty-state={overview.error ? 'error' : overview.data ? warranty.state : 'loading'} aria-label="Tình trạng bảo hành dự án">
      <div className="projectWarrantyPinLeft">
        <ShieldCheck size={18} aria-hidden="true"/>
        <div>
          <strong>Hạn bảo hành dự án</strong>
          <p>{overview.error ? 'Chưa tải được thông tin bảo hành.' : overview.data ? warranty.detail : 'Đang kiểm tra kỳ bảo hành…'}</p>
        </div>
      </div>
      {overview.error && <button type="button" className="secondary" onClick={overview.retry}>Thử tải lại bảo hành</button>}
      {overview.data && <StatusPill tone={warranty.tone}>{warranty.label}</StatusPill>}
    </div>

    <TabBar
      ariaLabel="Phân mục hồ sơ dự án"
      active={activeTab}
      onChange={setActiveTab}
      items={[
        {id: 'info', label: 'Thông tin', icon: <FolderOpen size={16} aria-hidden="true"/>},
        {id: 'handover', label: 'Bàn giao & bảo hành', badge: documents.data?.items.length, icon: <CalendarRange size={16} aria-hidden="true"/>},
        {id: 'lifecycle', label: 'Vòng đời', icon: <Workflow size={16} aria-hidden="true"/>},
      ]}
    />

    {activeTab === 'info' && <div className="projectDetailsGrid" role="tabpanel" aria-label="Thông tin dự án">
      <div className="stack projectMainCol">
        <ProjectManagement project={project.projectId} documents={documents.data?.items} section="info"
          onSaved={change=>setObserved(previous=>({...previous,...change}))}/>
      </div>
      <aside className="stack projectSideCol">
        <div className="panel projectSummary">
          <div><span>Mã dự án</span><strong>{cleanProjectCode(project.projectCode)}</strong></div>
          <div><span>Quản lý dự án phụ trách</span><strong>{observed.manager || project.primaryProjectManagerName || 'Chưa phân công'}</strong></div>
        </div>
      </aside>
    </div>}

    {activeTab === 'handover' && <div className="projectDetailsGrid" role="tabpanel" aria-label="Bàn giao và bảo hành">
      <div className="stack projectMainCol">
        <ProjectManagement project={project.projectId} documents={documents.data?.items} section="warranty"
          onWarrantyChange={() => setWarrantyTick(v => v + 1)}
          onSaved={change=>setObserved(previous=>({...previous,...change}))}/>
      </div>
      <aside className="stack projectSideCol">
        <section className="panel stack projectHandovers">
          <h2>Hồ sơ bàn giao</h2>
          <ResourceState state={documents} loading="Đang tải hồ sơ bàn giao…"/>
          {documents.data?.items.length === 0 && <EmptyState title="Chưa có hồ sơ bàn giao."/>}
          {documents.data?.items.map(item => <article className="projectDocument" key={item.id}>
            <div className="projectDocumentInfo"><FileText size={20} aria-hidden="true"/>
              <div><h3>{cleanProjectCode(item.documentNo)}</h3><p>Ngày bàn giao {formatDate(item.handoverDate)}</p></div>
            </div>
            {item.fileId ? <a className="secondary" href={'/api/v1/files/'+item.fileId+'/content'} target="_blank" rel="noreferrer">
              Xem PDF bàn giao <ArrowUpRight size={15} aria-hidden="true"/>
            </a> : <span>Chưa đính kèm PDF</span>}
          </article>)}
        </section>
      </aside>
    </div>}

    {activeTab === 'lifecycle' && <div role="tabpanel" aria-label="Vòng đời dự án">
      <Suspense fallback={<LoadingState label="Đang tải vòng đời dự án…"/>}>
        <Lifecycle project={project.projectId} embedded/>
      </Suspense>
    </div>}
  </section>;
}
